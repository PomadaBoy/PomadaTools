// Esc, × and Enter do what they say: one Esc closes one thing, what is on top (the Import preview, Settings,
// a Zone's Values), and the keys of the model behind it wait; the Zones or Areas card closed by hand, with ×
// or its button on the rail, ends what was begun from it, asked about when lines or a box changed would be
// lost; a red note about a length goes once a right one is typed; Enter presses Finish.
//   node build.mjs && node --test test/esc-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open } = pages('esc');
before(up);
after(down);

const WALLS = [{ id: 1, name: 'slab', category: 'Floors', at: [0, 0, 0], size: [10, 2, 10] }, { id: 2, name: 'wall', at: [20, 0, 0], size: [1, 4, 10] }];
const TABLE = 'Element ID,Pour\r\n1,P1\r\n2,P2\r\n';

const esc = (page) => page.keyboard.press('Escape');
const selected = (page) => page.evaluate(() => { const { selected: id } = window.viewer.state(); return id == null ? null : Number(id); });
const hidden = (page) => page.evaluate(() => window.viewer.state().hidden);
const defs = (page) => page.evaluate(() => window.viewer.ownDefs().map((d) => d.name));
/** The small title of the details panel: the category, or Zone; null when it is closed. */
const details = async (page) => (await page.isVisible('#panel') ? page.textContent('#panel .chip') : null);
/** Which of the two cards are open. */
const cards = async (page) => [await page.isVisible('#own-import'), await page.isVisible('#settings')];
/** Import… in the details (or another button for it), and the table picked in the browser's own window. */
async function importTable(page, button = '#panel [data-own-act="import"]') {
  const [pick] = await Promise.all([page.waitForEvent('filechooser'), page.click(button)]);
  await pick.setFiles({ name: 'pours.csv', mimeType: 'text/csv', buffer: Buffer.from(TABLE) });
  await page.waitForSelector('#own-import .oi-into');
}

// ---------- the Import preview and Settings ----------
test('Esc closes the Import preview, then Settings, one at a time, what is on top first; the Selection stays, the next Esc clears it', async () => {
  const s = await open([boxes('Top', WALLS)]), { page } = s;
  await s.clickAt([5, 2, 5]);
  assert.equal(await selected(page), 1);
  await page.click('#settings-toggle');
  await esc(page);
  assert.deepEqual([await cards(page), await page.getAttribute('#settings-toggle', 'aria-expanded'), await selected(page)], [[false, false], 'false', 1]);
  await importTable(page);
  await esc(page);
  assert.deepEqual([await cards(page), await selected(page), await defs(page)], [[false, false], 1, []], 'nothing imported');
  // both open: the preview lies over Settings; a menu over Settings too
  await s.card('filter');
  await page.click('#f-set');
  await page.click('#settings-toggle');
  await importTable(page, '#fs-import');
  assert.deepEqual(await cards(page), [true, true]);
  await esc(page);
  assert.deepEqual([await cards(page), await selected(page)], [[false, true], 1]);
  await page.click('#pick .pk-more[data-act="hide"]');
  assert.equal(await page.isVisible('#pk-menu'), true);
  await esc(page);
  assert.deepEqual([await page.isVisible('#pk-menu'), await cards(page), await selected(page)], [false, [false, true], 1], 'the menu alone');
  await esc(page);
  assert.deepEqual([await cards(page), await selected(page)], [[false, false], 1]);
  await esc(page);
  assert.equal(await selected(page), null);
  // the preview of what was imported
  await s.clickAt([5, 2, 5]);
  await importTable(page);
  await page.click('#own-import [data-oi="go"]');
  await esc(page);
  assert.deepEqual([await cards(page), await selected(page), await defs(page)], [[false, false], 1, ['Pour']]);
  await s.close();
});

test('Esc in a field of the Import preview or of Settings takes back what is typed there first; with nothing typed it closes the card', async () => {
  const s = await open([boxes('Fields', WALLS)]), { page } = s;
  const density = page.locator('#dens-list input'), name = page.locator('#own-import .oi-name');
  await s.clickAt([5, 2, 5]);
  await page.click('#settings-toggle');
  await page.selectOption('#set-units select >> nth=0', 'mm');
  await page.locator('#set-units select').first().focus();
  await esc(page);
  assert.deepEqual([await cards(page), await selected(page)], [[false, false], 1], 'a unit chosen, the keyboard still there');
  await page.click('#settings-toggle');
  assert.equal(await page.locator('#set-units select').first().inputValue(), 'mm', 'the unit is taken');
  await page.click('#densities summary');
  await density.click();
  await page.keyboard.type('2400');
  await esc(page);
  assert.deepEqual([await cards(page), await density.inputValue(), await selected(page)], [[false, true], '', 1]);
  // taken with Enter: that is what is there now
  await density.click();
  await page.keyboard.type('2400');
  await page.keyboard.press('Enter');
  await density.click();
  await page.keyboard.press('End');
  await page.keyboard.type('9');
  await esc(page);
  assert.deepEqual([await cards(page), await density.inputValue()], [[false, true], '2400']);
  await density.click();
  await esc(page);
  assert.deepEqual([await cards(page), await selected(page)], [[false, false], 1]);

  await importTable(page);
  await name.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' 1');
  await esc(page);
  assert.deepEqual([await cards(page), await name.inputValue(), await selected(page)], [[true, false], 'Pour', 1]);
  // a name typed and left is taken: Esc goes back to it, not further
  await name.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' 2');
  await page.keyboard.press('Tab');
  await name.click();
  await page.keyboard.press('End');
  await page.keyboard.type('3');
  await esc(page);
  assert.equal(await name.inputValue(), 'Pour 2');
  await name.click();
  await esc(page);
  assert.deepEqual([await cards(page), await selected(page), await defs(page)], [[false, false], 1, []]);
  await s.close();
});

test('Esc closes the Import preview or Settings also with the keyboard in a field behind them, which keeps what is typed in it', async () => {
  const s = await open([boxes('Outside', WALLS)]), { page } = s, search = page.locator('#f-search');
  await s.clickAt([5, 2, 5]);
  await s.card('filter');
  await page.click('#settings-toggle');
  await search.click();
  await page.keyboard.type('sl');
  await esc(page);
  assert.deepEqual([await cards(page), await search.inputValue(), await selected(page)], [[false, false], 'sl', 1]);
  // a table dropped on the page meanwhile
  await page.evaluate((text) => {
    const data = new DataTransfer();
    data.items.add(new File([text], 'pours.csv', { type: 'text/csv' }));
    for (const type of ['dragenter', 'dragover', 'drop']) document.body.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
  }, TABLE);
  await page.waitForSelector('#own-import .oi-into');
  await page.keyboard.type('ab');
  await esc(page);
  assert.deepEqual([await cards(page), await search.inputValue(), await selected(page)], [[false, false], 'slab', 1]);
  // one that takes Esc itself: its own first
  await s.card('areas');
  await page.click('#settings-toggle');
  const name = page.locator('#a-types .a-name').first();
  await name.click();
  await page.keyboard.type('x');
  await esc(page);
  assert.deepEqual([await cards(page), await name.inputValue()], [[false, true], 'Formwork']);
  await esc(page);
  assert.deepEqual(await cards(page), [false, false]);
  await s.close();
});

test('with the Import preview or Settings open, HH, HR, Delete and Ctrl+Z leave the model behind it alone; closed, they work again', async () => {
  const s = await open([boxes('Behind', WALLS)]), { page } = s;
  await s.card('areas');
  await s.clickAt([5, 2, 5]);
  await page.waitForTimeout(350);
  await page.click('#a-mark');   // Click faces off: clicks select
  await s.clickAt([20.5, 4, 5]);
  await page.keyboard.type('hh');
  await s.clickAt([5, 2, 5]);
  const now = async () => [await hidden(page), await page.evaluate(() => window.viewer.areas().map((a) => a.selected))], was = [1, [true]];
  assert.deepEqual(await now(), was);
  for (const show of [() => page.click('#settings-toggle'), () => importTable(page)]) {
    await page.keyboard.press('h');   // the first of two keys, the second once the card is open: no pair
    await show();
    await page.keyboard.press('r');
    assert.deepEqual(await now(), was, 'H, then R');
    await page.keyboard.type('hh');
    assert.deepEqual(await now(), was, 'HH');
    await page.keyboard.type('hr');
    assert.deepEqual(await now(), was, 'HR');
    await page.keyboard.press('Delete');
    assert.deepEqual(await now(), was, 'Delete');
    await page.keyboard.press('Control+z');
    assert.deepEqual(await now(), was, 'Ctrl+Z');
    await esc(page);
    assert.deepEqual([await cards(page), await now()], [[false, false], was]);
  }
  await page.keyboard.press('Control+z');
  assert.deepEqual(await now(), [0, [true]]);
  await page.keyboard.press('Delete');
  assert.deepEqual(await now(), [0, []]);
  await s.close();
});

test('an import just made, its note still in the card: Ctrl+Z takes back that, from a field of the details too, and nothing behind it', async () => {
  const s = await open([boxes('Imported', WALLS)]), { page } = s, field = page.locator('#panel .own tr[data-name="Pour"] .own-in');
  await s.clickAt([20.5, 4, 5]);
  await page.keyboard.type('hh');
  await s.clickAt([5, 2, 5]);
  for (const press of [() => page.keyboard.press('Control+z'), async () => { await field.click(); await page.keyboard.press('Control+z'); }]) {
    await importTable(page);
    await page.click('#own-import [data-oi="go"]');
    assert.deepEqual(await s.values(), { 'm1/u-1': { Pour: 'P1' }, 'm1/u-2': { Pour: 'P2' } });
    await press();
    assert.deepEqual([await s.values(), await defs(page), await cards(page)], [{}, [], [true, false]]);
    assert.match(await page.textContent('#oi-note'), /^Undone: Imported 2 values into Pour from pours\.csv\.$/);
    await page.keyboard.press('Control+z');
    assert.equal(await hidden(page), 1, 'what is hidden behind the card stays so');
    await esc(page);
  }
  await page.keyboard.press('Control+z');
  assert.equal(await hidden(page), 0);
  await s.close();
});

test('Ctrl+Z in an own parameter\'s field beside Settings: nothing behind it is undone; Esc leaves the field, then closes Settings', async () => {
  const s = await open([boxes('Beside', WALLS)]), { page } = s, field = page.locator('#panel .own tr[data-name="Pour"] .own-in');
  await s.clickAt([5, 2, 5]);
  await s.own('Pour', 'P1');
  await page.click('#settings-toggle');
  await field.focus();   // with Tab: Settings lie over it
  await page.keyboard.press('Control+z');
  assert.deepEqual(await s.values(), { 'm1/u-1': { Pour: 'P1' } });
  await esc(page);
  assert.deepEqual(await cards(page), [false, true]);
  await esc(page);
  assert.deepEqual([await cards(page), await selected(page)], [[false, false], 1]);
  await field.click();
  await page.keyboard.press('Control+z');
  assert.deepEqual(await s.values(), {});
  await s.close();
});

// ---------- a Zone's Values ----------
test('Esc closes a Zone\'s Values and leaves the Selection; the next clears it; in a field it takes back what is typed first; Measure ends before them', async () => {
  const s = await open([boxes('Values', WALLS)]), { page } = s;
  const values = async () => { await s.card('zones'); await page.click('#z-list .z-values'); assert.equal(await details(page), 'Zone'); };
  await s.heights(0, 1);
  // nothing selected
  await values();
  await esc(page);
  assert.equal(await details(page), null);
  // something selected: its details are back
  await s.clickAt([5, 2, 5]);
  await values();
  await esc(page);
  assert.deepEqual([await details(page), await selected(page)], ['Floors · Part', 1]);
  await esc(page);
  assert.deepEqual([await details(page), await selected(page)], [null, null]);
  // a value being typed
  await s.clickAt([5, 2, 5]);
  await values();
  await s.own('Pour', 'P1');
  const field = page.locator('#panel .own tr[data-name="Pour"] .own-in');
  await field.click();
  await page.keyboard.press('End');
  await page.keyboard.type('x');
  await esc(page);
  assert.deepEqual([await details(page), await field.inputValue()], ['Zone', 'P1']);
  await page.click('#panel [data-own-act="add"]');   // the keyboard goes to its name
  await page.keyboard.type('Shift');
  await esc(page);
  assert.deepEqual([await details(page), await page.inputValue('.own-add [name="name"]')], ['Zone', '']);
  await esc(page);
  assert.deepEqual([await details(page), await selected(page)], ['Floors · Part', 1]);
  await values();
  // Settings over them, Measure on: each its own Esc
  await page.click('#tb-measure');
  await page.click('#settings-toggle');
  const measuring = () => page.evaluate(() => document.querySelector('#viewport').classList.contains('measuring'));
  assert.equal(await measuring(), true);
  await esc(page);
  assert.deepEqual([await cards(page), await measuring(), await details(page)], [[false, false], true, 'Zone']);
  await esc(page);
  assert.deepEqual([await measuring(), await details(page), await selected(page)], [false, 'Zone', 1]);
  await esc(page);
  assert.deepEqual([await details(page), await selected(page)], ['Floors · Part', 1]);
  // Properties folded away: the Values are not on top of anything, Esc is the Selection's
  await values();
  await page.click('#panel [data-a="props-off"]');
  await esc(page);
  assert.equal(await selected(page), null);
  await s.close();
});

test('Esc in a field of + Add in an Element\'s details takes back what is typed and leaves the field; the next Esc clears the Selection', async () => {
  const s = await open([boxes('AddEsc', WALLS)]), { page } = s;
  const field = (name) => page.locator(`#panel .own-add [name="${name}"]`);
  const inField = () => page.evaluate(() => !!document.activeElement.closest('.own-add'));
  const add = async () => { await s.clickAt([5, 2, 5]); await page.click('#panel [data-own-act="add"]'); };
  await add();   // the keyboard goes to its name
  await page.keyboard.type('Pour');
  await esc(page);
  assert.deepEqual([await field('name').inputValue(), await inField(), await selected(page)], ['', false, 1]);
  await esc(page);
  assert.equal(await selected(page), null);
  // another field of it: the name typed before stays; nothing typed, and a list to choose from: left too
  await page.waitForTimeout(350);
  await add();
  await page.keyboard.type('Weight');
  await field('kind').selectOption('number');
  await field('unit').click();
  await page.keyboard.type('kg');
  await esc(page);
  assert.deepEqual([await field('name').inputValue(), await field('unit').inputValue(), await inField(), await selected(page)], ['Weight', '', false, 1]);
  for (const name of ['unit', 'kind']) {
    await field(name).focus();
    await esc(page);
    assert.deepEqual([await field('kind').inputValue(), await inField(), await selected(page)], ['number', false, 1], name);
  }
  await esc(page);
  assert.deepEqual([await selected(page), await defs(page)], [null, []]);
  await s.close();
});

// ---------- the Sketch ----------
/** + Sketch on the slab's top. */
async function sketch(s) {
  await s.card('zones');
  await s.page.click('#z-sketch');
  await s.look([0, 0, 0], [10, 2, 10]);
  await s.clickAt([5, 2, 5]);
}
/** A line across the slab's top at x, ended with Enter (or not). */
async function line(s, x, end = true) {
  await s.clickAt([x, 2, 0]);
  await s.clickAt([x, 2, 10]);
  if (end) await s.page.keyboard.press('Enter');
}
const pointTo = async (page, p) => { await page.mouse.move(...await page.evaluate((q) => window.viewer.project(q), p), { steps: 3 }); await page.waitForTimeout(60); };
const drawing = (page) => page.evaluate(() => { const k = window.viewer.sketch(); return k && { lines: k.lines.length, at: k.at.length, tool: k.tool }; });
const zoneAreas = (page) => page.evaluate(() => window.viewer.zones().zones.map((z) => Math.round(z.area)).sort((a, b) => a - b));
/** A note under a card's list, when it is red. */
const red = (page, id = '#z-note') => page.evaluate((q) => { const n = document.querySelector(q); return n.classList.contains('error') ? n.textContent : ''; }, id);
/** Tab, as often as it takes to come to the form's button. */
async function tabTo(page, za) {
  const on = () => page.evaluate(() => document.activeElement?.dataset?.za ?? null);
  for (let i = 0; i < 120 && await on() !== za; i++) await page.keyboard.press('Tab');
  assert.equal(await on(), za);
}
/** What the page asks before what was drawn or changed is lost. */
const LOST = 'Leave the drawing? Its lines are lost; Finish keeps them.', CHANGED = 'Leave the drawing? What you changed in it is lost; Finish keeps it.';
const BOX_CHANGED = 'Leave the box? What you changed in it is lost; Finish keeps it.';
/** What the page asked, and what is answered: yes false is Cancel. */
function questions(page) {
  const q = { asked: [], yes: false };
  page.on('dialog', (d) => { q.asked.push(d.message()); return q.yes ? d.accept() : d.dismiss(); });
  return q;
}

test('× on the Zones card ends the Sketch: at once without a line, after a question with one; to keep drawing leaves all as it was', async () => {
  const s = await open([boxes('Cross', WALLS)]), { page } = s, q = questions(page);
  const closed = async () => [await page.isVisible('#zones'), await drawing(page)];
  // no face yet; a face; one point, no line yet; a line taken back
  await s.card('zones');
  await page.click('#z-sketch');
  await page.click('#z-close');
  assert.deepEqual(await closed(), [false, null]);
  for (const draw of [async () => {}, () => s.clickAt([3, 2, 3]), async () => { await line(s, 3); for (let i = 0; i < 3; i++) await page.keyboard.press('Control+z'); }]) {
    await sketch(s);
    await draw();
    await page.click('#z-close');
    assert.deepEqual(await closed(), [false, null]);
  }
  assert.deepEqual(q.asked, []);
  // clicks select again
  await s.clickAt([5, 2, 5]);
  assert.equal(await selected(page), 1);
  await esc(page);

  // a line, and another half drawn, with the tool that is on
  await sketch(s);
  await line(s, 3);
  await line(s, 6, false);
  const was = await drawing(page);
  assert.deepEqual(was, { lines: 1, at: 2, tool: 'line' });
  await page.click('#z-close');
  assert.deepEqual([q.asked, await closed()], [[LOST], [true, was]]);
  await page.click('#z-form [data-tool="modify"]');
  await page.click('#z-close');
  assert.deepEqual([q.asked.length, await closed()], [2, [true, { lines: 2, at: 0, tool: 'modify' }]]);
  // and on with it
  await page.click('#z-form [data-tool="line"]');
  await line(s, 8);
  assert.equal((await drawing(page)).lines, 3);
  q.yes = true;
  await page.click('#z-close');
  assert.deepEqual([q.asked.length, await closed(), await zoneAreas(page)], [3, [false, null], []]);
  await s.clickAt([5, 2, 5]);
  assert.equal(await selected(page), 1);
  await s.card('zones');
  assert.equal(await page.isHidden('#z-form'), true, 'nothing of the drawing is left in the card');
  await s.close();
});

test('× on the Zones card in Edit sketch: the zones as they were before it, asked about when the lines were changed', async () => {
  const s = await open([boxes('CrossEdit', WALLS)]), { page } = s, q = questions(page);
  const edit = async () => { await s.card('zones'); await page.click('#z-list li:first-child [data-za="edit"]'); await s.look([0, 0, 0], [10, 2, 10]); };
  await sketch(s);
  await line(s, 3);
  await page.click('#z-form [data-za="finish"]');
  await s.settled();
  assert.deepEqual(await zoneAreas(page), [30, 70]);
  // as it was opened: nothing to lose, nothing to ask
  await edit();
  await page.click('#z-close');
  assert.deepEqual([q.asked, await page.isVisible('#zones'), await drawing(page)], [[], false, null]);
  await edit();
  await page.click('#z-form [data-tool="line"]');
  await line(s, 6);
  await page.click('#z-close');
  assert.deepEqual([q.asked, await page.isVisible('#zones'), await drawing(page)], [[CHANGED], true, { lines: 2, at: 0, tool: 'line' }]);
  q.yes = true;
  await page.click('#z-close');
  await s.settled();
  assert.deepEqual([q.asked.length, await page.isVisible('#zones'), await drawing(page), await zoneAreas(page)], [2, false, null, [30, 70]]);
  await edit();
  assert.equal((await drawing(page)).lines, 1, 'its line as it was drawn');
  await s.close();
});

test('the Zones button on the rail, pressed to close the card, ends the Sketch as × does; another card opened leaves it on, unasked', async () => {
  const s = await open([boxes('Rail', WALLS)]), { page } = s, q = questions(page);
  const now = async () => [await page.isVisible('#zones'), await drawing(page)];
  await sketch(s);
  await page.click('#tb-zones');
  assert.deepEqual([q.asked, await now()], [[], [false, null]], 'without a line: at once');
  await s.clickAt([5, 2, 5]);
  assert.equal(await selected(page), 1, 'clicks select again');
  await esc(page);

  // a line, and another half drawn
  await sketch(s);
  await line(s, 3);
  await line(s, 6, false);
  const was = { lines: 1, at: 2, tool: 'line' };
  await page.click('#tb-zones');
  assert.deepEqual([q.asked, await now()], [[LOST], [true, was]]);
  assert.equal(await page.getAttribute('#tb-zones', 'aria-expanded'), 'true');
  // Files in its place, and the button to open the card again: the drawing goes on
  await page.click('#tb-files');
  assert.deepEqual([q.asked.length, await now()], [1, [false, was]]);
  await page.click('#tb-zones');
  assert.deepEqual([q.asked.length, await now()], [1, [true, was]]);
  await page.keyboard.press('Enter');
  await line(s, 8);
  assert.equal((await drawing(page)).lines, 3);
  q.yes = true;
  await page.click('#tb-zones');
  assert.deepEqual([q.asked.length, await now(), await zoneAreas(page)], [2, [false, null], []]);
  await s.clickAt([5, 2, 5]);
  assert.equal(await selected(page), 1);
  await s.close();
});

/** The two ways to close a card by hand: its × and its button on the rail. */
const CLOSE = { zones: ['#z-close', '#tb-zones'], areas: ['#a-close', '#tb-areas'] };

test('× on the Zones card and its button on the rail end + Split while its points are picked: clicks select again', async () => {
  const s = await open([boxes('CloseSplit', WALLS)]), { page } = s, q = questions(page);
  const picking = () => page.evaluate(() => document.querySelector('#viewport').classList.contains('picking'));
  for (const close of CLOSE.zones) {
    for (const points of [[], [[3, 2, 3]]]) {
      await s.card('zones');
      await page.click('#z-split');
      for (const p of points) await s.clickAt(p);
      assert.equal(await picking(), true);
      await page.click(close);
      assert.deepEqual([await page.isVisible('#zones'), await picking()], [false, false], `${close}, ${points.length} picked`);
      await page.waitForTimeout(350);   // (two clicks soon after each other fit the view)
      await s.clickAt([5, 2, 5]);
      assert.equal(await selected(page), 1);
      await esc(page);
      await s.card('zones');
      assert.equal(await page.isHidden('#z-form'), true, 'nothing of it is left in the card');
    }
  }
  assert.deepEqual(q.asked, []);
  await s.close();
});

/** A box Zone around the slab, and what is done with it: zone: as it is in the list, box: the one being edited (null: none), edit: Edit box, turnTo: a turn typed, the keyboard still in its field. */
async function boxZone(s) {
  const { page } = s;
  await s.boxCut([5, 2, 5]);
  await s.card('zones');
  await page.click('#z-box');
  await page.click('#z-form button[type="submit"]');
  await s.settled();
  await page.click('#vis-cuts');
  return {
    zone: () => page.evaluate(() => { const [{ min, max, angle }] = window.viewer.zones().zones; return { min, max, angle }; }),
    box: () => page.evaluate(() => { const b = window.viewer.boxEdit(); return b && { min: b.min, max: b.max, angle: Math.round(b.angle * 1000) / 1000 }; }),
    edit: async () => { await s.card('zones'); await page.click('#z-list [data-za="edit-box"]'); },
    turnTo: async (deg) => { await page.click('#z-box-turn', { clickCount: 3 }); await page.keyboard.type(deg); },
  };
}

test('× on the Zones card and its button on the rail end Edit box, after a question when the box was changed; the zone stays as it was', async () => {
  const s = await open([boxes('CloseBox', WALLS)]), { page } = s, q = questions(page);
  const { zone, box, edit, turnTo } = await boxZone(s);
  const now = async () => [await page.isVisible('#zones'), await box()];
  const was = await zone();
  for (const close of CLOSE.zones) {
    q.yes = false;
    q.asked.length = 0;
    // as it was opened; changed and taken back again, with Ctrl+Z or by hand
    await edit();
    await page.click(close);
    assert.deepEqual([q.asked, await now()], [[], [false, null]], close);
    for (const back of [() => page.keyboard.press('Control+z'), async () => { await turnTo('0'); await page.keyboard.press('Tab'); }]) {
      await edit();
      await turnTo('10');
      await page.keyboard.press('Tab');
      await page.locator(':focus').blur();
      await back();
      assert.equal((await box()).angle, 0);
      await page.click(close);
      assert.deepEqual([q.asked, await now()], [[], [false, null]], `${close}, taken back`);
    }
    // turned with the arrow keys, the keyboard still in the field
    await edit();
    await page.click('#z-box-turn');
    await page.keyboard.press('ArrowUp');
    await page.click(close);
    assert.deepEqual([q.asked, (await now())[1]?.angle], [[BOX_CHANGED], 1], `${close}, arrow keys`);
    await page.click('#z-form [data-za="cancel"]');
    q.asked.length = 0;
    // typed, the keyboard still in the field: kept, then left
    await edit();
    await turnTo('10');
    const turned = await box();
    assert.equal(turned.angle, 10);
    await page.click(close);
    assert.deepEqual([q.asked, await now()], [[BOX_CHANGED], [true, turned]], `${close}, kept`);
    await turnTo('20');
    assert.equal((await box()).angle, 20, 'and on with it');
    q.yes = true;
    await page.click(close);
    assert.deepEqual([q.asked, await now(), await zone()], [[BOX_CHANGED, BOX_CHANGED], [false, null], was], `${close}, left`);
    await page.waitForTimeout(350);
    await s.clickAt([5, 2, 5]);
    assert.equal(await selected(page), 1, 'clicks select again');
    await esc(page);
    await s.card('zones');
    assert.equal(await page.isHidden('#z-form'), true, 'nothing of it is left in the card');
  }
  await s.close();
});

/** Whether clicks on the model measure, mark faces (Areas) or pick points for a file. */
const taken = (page) => page.evaluate(() => ['measuring', 'picking'].some((c) => document.querySelector('#viewport').classList.contains(c)));
/** Which of these cards are open. */
const openCards = (page, ...ids) => page.evaluate((all) => all.filter((id) => document.querySelector(`#${id}`).getClientRects().length), ids);

test('Measure, Areas and Pick points ask before a changed box is lost, once; kept, all is as it was; a box not changed ends at once; other cards leave Edit box on', async () => {
  const s = await open([boxes('BoxTaken', WALLS)]), { page } = s, q = questions(page);
  const { zone, box, edit, turnTo } = await boxZone(s), was = await zone();
  const cardsNow = () => openCards(page, 'zones', 'measure', 'areas', 'files', 'filter', 'colour');
  const others = {
    measure: { from: 'zones', press: () => page.click('#tb-measure'), to: 'measure' },
    areas: { from: 'zones', press: () => page.click('#tb-areas'), to: 'areas' },
    points: { from: 'files', press: () => page.click('#files [data-a="pick"].ghost'), to: 'files' },
  };
  const openEdit = async (name) => {
    await edit();
    if (name !== 'points') return;
    await page.click('#tb-files');
    if (await page.isHidden('#files .fl-move')) await page.click('#files [data-a="move"]');
  };
  for (const [name, { from, press, to }] of Object.entries(others)) {
    q.asked.length = 0;
    await openEdit(name);
    await press();
    assert.deepEqual([q.asked, await box(), await cardsNow(), await taken(page)], [[], null, [to], true], `${name}, not changed`);
    await esc(page);
    assert.equal(await taken(page), false);
    // changed: kept, then left
    await edit();
    await turnTo('10');
    await page.keyboard.press('Tab');
    if (name === 'points') await page.click('#tb-files');
    q.yes = false;
    await press();
    assert.deepEqual([q.asked, (await box())?.angle, await cardsNow(), await taken(page)], [[BOX_CHANGED], 10, [from], false], `${name}, kept`);
    q.yes = true;
    await press();
    assert.deepEqual([q.asked, await box(), await cardsNow(), await taken(page), await zone()], [[BOX_CHANGED, BOX_CHANGED], null, [to], true, was], `${name}, left`);
    await esc(page);
  }
  // the others take no clicks: Edit box goes on behind them
  q.asked.length = 0;
  q.yes = false;
  await edit();
  await turnTo('10');
  await page.keyboard.press('Tab');
  for (const name of ['filter', 'files', 'colour', 'views', 'clashes', 'cuts', 'qto']) {
    await page.click(`#tb-${name}`);
    assert.deepEqual([q.asked, (await box())?.angle, await openCards(page, name)], [[], 10, [name]], name);
  }
  await page.click('#tb-zones');
  assert.deepEqual([q.asked, (await box()).angle], [[], 10]);
  await page.click('#z-form [data-za="finish-box"]');
  await s.settled();
  assert.deepEqual([q.asked, Math.round((await zone()).angle * 180 / Math.PI)], [[], 10], 'Finish keeps it');
  await s.close();
});

test('Cut with lines in an Area\'s details, Edit box or a Sketch on: asked before it is lost; kept, nothing is drawn on the Area', async () => {
  const s = await open([boxes('BoxArea', WALLS)]), { page } = s, q = questions(page);
  const { box, edit, turnTo } = await boxZone(s);
  await s.card('areas');
  await s.clickAt([20.5, 4, 5]);
  await page.waitForFunction(() => window.viewer.areas().length === 1);
  await page.click('#a-mark');   // Click faces off
  const pickArea = async () => { await page.waitForTimeout(350); await s.clickAt([20.5, 4, 5]); };
  const cutIt = () => page.click('#panel [data-area-act="cut"]');
  await pickArea();
  await edit();
  await turnTo('10');
  await page.keyboard.press('Tab');
  await cutIt();
  assert.deepEqual([q.asked, (await box())?.angle, await openCards(page, 'zones', 'areas'), await drawing(page)], [[BOX_CHANGED], 10, ['zones'], null]);
  q.yes = true;
  await cutIt();
  assert.deepEqual([q.asked.length, await box(), await openCards(page, 'zones', 'areas'), await drawing(page)], [2, null, ['areas'], { lines: 0, at: 0, tool: 'line' }]);
  await page.click('#a-close');
  // a line of a Sketch of the Zones
  await pickArea();
  await s.card('zones');
  await page.click('#z-sketch');
  await s.clickAt([5, 2, 5]);
  await line(s, 3);
  const was = await drawing(page);
  q.asked.length = 0;
  q.yes = false;
  await cutIt();
  assert.deepEqual([q.asked, await openCards(page, 'zones', 'areas'), await drawing(page)], [[LOST], ['zones'], was]);
  await s.close();
});

test('another choice under Cuts is a change, in Edit box and in Edit sketch: asked about; changed back, it is none', async () => {
  const s = await open([boxes('CutsChanged', WALLS)]), { page } = s, q = questions(page);
  const { edit, box } = await boxZone(s);
  const choose = (id) => page.click(`#z-form [data-cut="${id}"]`), chosen = () => page.evaluate(() => document.querySelector('#z-form [data-cut][aria-pressed="true"]')?.dataset.cut ?? null);
  /** Each way out of it: chosen and chosen back, unasked; another one, asked: kept, then left; opened again as it was. */
  async function through(openIt, first, other, message, on) {
    for (const way of [...CLOSE.zones, '#tb-measure', '#tb-areas']) {
      q.asked.length = 0;
      await openIt();
      assert.equal(await chosen(), first);
      await choose(other);
      await choose(first);
      await page.click(way);
      assert.deepEqual([q.asked, await on()], [[], null], `${way}, chosen back`);
      await openIt();
      await choose(other);
      q.yes = false;
      await page.click(way);
      assert.deepEqual([q.asked, await openCards(page, 'zones', 'measure', 'areas'), await chosen()], [[message], ['zones'], other], `${way}, kept`);
      q.yes = true;
      await page.click(way);
      assert.deepEqual([q.asked.length, await on()], [2, null], `${way}, left`);
    }
  }
  await through(edit, 'all', 'sel', BOX_CHANGED, box);
  // the zone taken away, a sketch's two instead: they divide the slab alone
  await s.card('zones');
  await page.click('#z-list [data-za="remove"]');
  await sketch(s);
  await line(s, 3);
  await page.click('#z-form [data-za="finish"]');
  await s.settled();
  await through(async () => { await s.card('zones'); await page.click('#z-list li:first-child [data-za="edit"]'); }, 'one', 'all', CHANGED, () => drawing(page));
  // a new sketch without a line: nothing to lose, whatever it would cut
  q.asked.length = 0;
  await sketch(s);
  await choose('all');
  await page.click('#z-close');
  assert.deepEqual([q.asked, await drawing(page)], [[], null]);
  await s.close();
});

test('all lines deleted is a change, of an Area\'s lines and in Edit sketch: asked about; taken back with Ctrl+Z it is none; one point alone neither', async () => {
  const s = await open([boxes('LinesGone', WALLS)]), { page } = s, q = questions(page);
  const areas = () => page.evaluate(() => window.viewer.areas().map((a) => Math.round(a.net)).sort((a, b) => a - b));
  const deleteLine = async () => { await page.waitForTimeout(350); await s.clickAt([3, 2, 5]); await page.keyboard.press('Delete'); assert.equal((await drawing(page)).lines, 0); };
  /** The line deleted, each way out: taken back, unasked; asked: kept, then left; what it cut is as it was. */
  async function through(openIt, card, ways, result) {
    const was = await result();
    for (const way of ways) {
      q.asked.length = 0;
      await openIt();
      await deleteLine();
      await page.keyboard.press('Control+z');
      assert.equal((await drawing(page)).lines, 1);
      await page.click(way);
      assert.deepEqual([q.asked, await drawing(page)], [[], null], `${way}, taken back`);
      await openIt();
      await page.click('#z-form [data-tool="line"]');
      await s.clickAt([6, 2, 3]);
      await page.click(way);
      assert.deepEqual([q.asked, await drawing(page)], [[], null], `${way}, one point`);
      await openIt();
      await deleteLine();
      q.yes = false;
      await page.click(way);
      assert.deepEqual([q.asked, await openCards(page, 'zones', 'measure', 'areas'), (await drawing(page))?.lines], [[CHANGED], [card], 0], `${way}, kept`);
      q.yes = true;
      await page.click(way);
      await s.settled();
      assert.deepEqual([q.asked, await drawing(page), await result()], [[CHANGED, CHANGED], null, was], `${way}, left`);
    }
  }
  await s.card('areas');
  await s.look([0, 0, 0], [10, 2, 10]);
  await s.clickAt([5, 2, 5]);
  await page.waitForFunction(() => window.viewer.areas().length === 1);
  await page.click('#a-mark');   // Click faces off
  const cutLines = async () => { await s.card('areas'); await page.click('#a-cut'); if (!await page.isVisible('#z-form [data-tool]')) { await page.waitForTimeout(350); await s.clickAt([5, 2, 5]); } };
  await cutLines();
  await line(s, 3);
  await page.click('#z-form [data-za="finish"]');
  await s.settled();
  assert.deepEqual(await areas(), [30, 70]);
  await through(cutLines, 'areas', [...CLOSE.areas, '#tb-measure', '#tb-zones'], areas);
  // Finish instead: one Area again
  await cutLines();
  await deleteLine();
  await page.click('#z-form [data-za="finish"]');
  await s.settled();
  assert.deepEqual(await areas(), [100]);
  // the zones of a sketch
  await sketch(s);
  await line(s, 3);
  await page.click('#z-form [data-za="finish"]');
  await s.settled();
  await through(async () => { await s.card('zones'); await page.click('#z-list li:first-child [data-za="edit"]'); await s.look([0, 0, 0], [10, 2, 10]); }, 'zones', [...CLOSE.zones, '#tb-measure', '#tb-areas'], () => zoneAreas(page));
  await s.close();
});

test('Esc in a list\'s values and in a date\'s format in Manage takes back what is typed and leaves the field; the next Esc clears the Selection', async () => {
  const s = await open([boxes('Manage', WALLS)]), { page } = s;
  const list = () => page.evaluate(() => window.viewer.ownDefs().find((d) => d.name === 'Status').list);
  const inManage = () => page.evaluate(() => !!document.activeElement.closest('.own-manage'));
  const values = page.locator('#panel .own-values'), format = page.locator('#panel .own-format');
  await s.clickAt([5, 2, 5]);
  await page.click('#panel [data-own-act="add"]');
  await page.fill('.own-add [name="name"]', 'Status');
  await page.selectOption('.own-add [name="kind"]', 'list');
  await page.fill('.own-add [name="list"]', 'Open\nDone');
  await page.click('.own-add button[type="submit"]');
  await s.own('Poured', null, { kind: 'date' });
  await page.click('#panel [data-own-act="manage"]');
  // typed: taken back, the field left, nothing taken with Done
  await values.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('X');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Late');
  assert.equal(await values.inputValue(), 'Open\nDoneX\nLate');
  await esc(page);
  assert.deepEqual([await values.inputValue(), await inManage(), await selected(page)], ['Open\nDone', false, 1]);
  await page.click('#panel [data-own-act="done"]');
  assert.deepEqual(await list(), ['Open', 'Done']);
  // taken before: back to that, not further
  await page.click('#panel [data-own-act="manage"]');
  await values.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('X');
  await page.keyboard.press('Tab');
  assert.deepEqual(await list(), ['Open', 'DoneX']);
  await values.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('Y');
  await esc(page);
  assert.deepEqual([await values.inputValue(), await list(), await inManage()], ['Open\nDoneX', ['Open', 'DoneX'], false]);
  // nothing typed: left too; the next clears the Selection
  await values.click();
  await esc(page);
  assert.deepEqual([await inManage(), await selected(page)], [false, 1]);
  await esc(page);
  assert.equal(await selected(page), null);
  // a date's format: one chosen is taken at once, as the browser says so then; Esc leaves the field, Ctrl+Z takes it back
  await page.waitForTimeout(350);
  await s.clickAt([5, 2, 5]);
  if (!await format.isVisible()) await page.click('#panel [data-own-act="manage"]');
  const first = await format.inputValue();
  await format.focus();
  await page.keyboard.press('ArrowDown');
  const chosen = await format.inputValue();
  assert.notEqual(chosen, first);
  await esc(page);
  assert.deepEqual([await format.inputValue(), await inManage(), await selected(page)], [chosen, false, 1]);
  await page.keyboard.press('Control+z');
  assert.equal(await format.inputValue(), first);
  await format.focus();
  await esc(page);
  assert.deepEqual([await format.inputValue(), await inManage(), await selected(page)], [first, false, 1], 'nothing chosen');
  await esc(page);
  assert.equal(await selected(page), null);
  await s.close();
});

test('× on the Areas card and its button on the rail ask before a drawing with lines in it is lost; without lines it ends at once', async () => {
  const s = await open([boxes('CloseAreas', WALLS)]), { page } = s, q = questions(page);
  const now = async () => [await page.isVisible('#areas'), await drawing(page)];
  const areas = () => page.evaluate(() => window.viewer.areas().map((a) => Math.round(a.net)).sort((a, b) => a - b));
  const cut = async () => { await s.card('areas'); await page.click('#a-cut'); await s.clickAt([5, 2, 5]); };
  await s.card('areas');
  await s.look([0, 0, 0], [10, 2, 10]);
  await s.clickAt([5, 2, 5]);
  await page.waitForFunction(() => window.viewer.areas().length === 1);
  await page.click('#a-mark');   // Click faces off
  for (const close of CLOSE.areas) {
    q.asked.length = 0;
    // no area picked yet; picked, no line; one point
    await s.card('areas');
    await page.click('#a-cut');
    await page.click(close);
    assert.deepEqual([q.asked, await now()], [[], [false, null]], close);
    for (const points of [[], [[3, 2, 3]]]) {
      await cut();
      for (const p of points) await s.clickAt(p);
      assert.deepEqual(await drawing(page), { lines: 0, at: points.length, tool: 'line' });
      await page.click(close);
      assert.deepEqual([q.asked, await now()], [[], [false, null]], `${close}, ${points.length} points`);
    }
    // a line, and another half drawn: kept, then left
    await cut();
    await line(s, 3);
    await line(s, 6, false);
    q.yes = false;
    await page.click(close);
    assert.deepEqual([q.asked, await now()], [[LOST], [true, { lines: 1, at: 2, tool: 'line' }]], `${close}, kept`);
    await page.keyboard.press('Enter');
    q.yes = true;
    await page.click(close);
    assert.deepEqual([q.asked, await now(), await areas()], [[LOST, LOST], [false, null], [100]], `${close}, left`);
  }
  // lines it has already: asked about when they were changed
  await cut();
  await line(s, 3);
  await page.click('#z-form [data-za="finish"]');
  await s.settled();
  assert.deepEqual(await areas(), [30, 70]);
  for (const close of CLOSE.areas) {
    q.asked.length = 0;
    await cut();
    assert.deepEqual(await drawing(page), { lines: 1, at: 0, tool: 'modify' });
    await page.click(close);
    assert.deepEqual([q.asked, await now()], [[], [false, null]], `${close}, as it was opened`);
    await cut();
    await page.click('#z-form [data-tool="line"]');
    await line(s, 6);
    await page.click(close);
    assert.deepEqual([q.asked, await now(), await areas()], [[CHANGED], [false, null], [30, 70]], `${close}, changed`);
  }
  await s.close();
});

test('a sketch behind Settings: Delete, Backspace and Ctrl+Z leave it alone, Enter still ends its line; Esc closes Settings, then goes on in the sketch', async () => {
  const s = await open([boxes('SkSettings', WALLS)]), { page } = s;
  const sel = () => page.evaluate(() => window.viewer.sketch().sel);
  await sketch(s);
  await line(s, 3);
  await line(s, 6, false);
  await page.click('#settings-toggle');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Backspace');
  assert.deepEqual(await drawing(page), { lines: 1, at: 2, tool: 'line' });
  await page.keyboard.press('Enter');
  assert.deepEqual(await drawing(page), { lines: 2, at: 0, tool: 'line' });
  await esc(page);
  await page.click('#z-form [data-tool="modify"]');
  await s.clickAt([3, 2, 5]);
  const line3 = await sel();
  assert.equal(line3?.line, 0);
  await page.click('#settings-toggle');
  await page.keyboard.press('Delete');
  assert.equal((await drawing(page)).lines, 2);
  await esc(page);
  assert.deepEqual([await cards(page), (await drawing(page)).lines, await sel()], [[false, false], 2, line3]);
  await page.keyboard.press('Delete');
  assert.equal((await drawing(page)).lines, 1);
  await page.keyboard.press('Control+z');
  assert.equal((await drawing(page)).lines, 2);
  await esc(page);
  assert.equal(await drawing(page), null);
  await s.close();
});

test('Sketch: a red note about a length goes as soon as a right one is typed, and stays while it is wrong', async () => {
  const s = await open([boxes('Red', WALLS)]), { page } = s, field = page.locator('#z-sk-len');
  const retype = async (text, box = field) => { await box.click(); await page.keyboard.press('Control+a'); await page.keyboard.type(text); };
  const WRONG = 'Type the length in metres, as 2.5.';
  await sketch(s);
  // a line's length, typed over the model
  await s.clickAt([3, 2, 1]);
  await pointTo(page, [3, 2, 8]);
  await page.keyboard.type('2..5');
  await page.keyboard.press('Enter');
  assert.equal(await red(page), WRONG);
  await retype('abc');
  assert.equal(await red(page), WRONG, 'still wrong');
  await page.keyboard.press('Enter');
  assert.equal(await red(page), WRONG, 'and taken');
  await retype('0');
  assert.equal(await red(page), WRONG, 'no length either');
  await retype('2.5');
  assert.equal(await red(page), '', 'right, before Enter');
  await pointTo(page, [3, 2, 7]);
  await page.keyboard.press('Enter');
  assert.deepEqual([await red(page), (await drawing(page)).at], ['', 2]);
  // right, but no way to go yet: once it is taken by a click
  await esc(page);
  await s.clickAt([3, 2, 1]);
  await page.keyboard.type('2.5');
  await page.keyboard.press('Enter');
  assert.match(await red(page), /^Point the way to go/);
  await s.clickAt([3, 2, 7]);
  assert.deepEqual([await red(page), (await drawing(page)).at], ['', 2]);
  await page.keyboard.press('Enter');

  // a rectangle's size
  await page.click('#z-form [data-tool="rect"]');
  await s.clickAt([5, 2, 2]);
  await pointTo(page, [8, 2, 5]);
  await retype('3 x');
  await page.keyboard.press('Enter');
  assert.match(await red(page), /^Type the rectangle's size/);
  await retype('x 2');
  assert.match(await red(page), /^Type the rectangle's size/);
  await retype('3 x 2');
  assert.equal(await red(page), '');
  await page.keyboard.press('Enter');
  assert.equal((await drawing(page)).lines, 2);

  // Pick edge's offset: none, and one off the face
  await page.click('#z-form [data-tool="edge"]');
  await pointTo(page, [5, 2, 9.95]);
  await retype('0');
  await page.keyboard.press('Enter');
  assert.match(await red(page), /^Type the offset first/);
  await retype('1');
  assert.equal(await red(page), '');
  await retype('50');
  await page.keyboard.press('Enter');
  assert.equal(await red(page), 'At that offset the line is off the face.');
  await field.click();
  await page.keyboard.press('End');
  await page.keyboard.type('0');
  assert.equal(await red(page), 'At that offset the line is off the face.', '500: a length, but off the face too');
  await retype('1');
  assert.equal(await red(page), '');
  await page.keyboard.press('Enter');
  assert.equal((await drawing(page)).lines, 3);
  // 5 m to the left of the line at 3 m is off the face, to its right it is not: the same offset, taken there
  await pointTo(page, [2.9, 2, 2]);
  await retype('5');
  await page.keyboard.press('Enter');
  assert.equal(await red(page), 'At that offset the line is off the face.');
  await s.clickAt([3.1, 2, 2]);
  assert.deepEqual([await red(page), (await drawing(page)).lines], ['', 4]);

  // Modify's distance
  await page.click('#z-form [data-tool="modify"]');
  await s.clickAt([3, 2, 2]);
  await retype('abc');
  await page.keyboard.press('Enter');
  assert.match(await red(page), /^Type the distance/);
  await page.keyboard.type('4');
  assert.equal(await red(page), '');

  // the grid's spacing: its own note, not the length's
  await retype('abc', page.locator('#z-sk-gx'));
  await page.keyboard.press('Enter');
  assert.match(await red(page), /^Type the grid's spacing/);
  await retype('4');
  assert.match(await red(page), /^Type the grid's spacing/, 'a right distance is no right spacing');
  await retype('2', page.locator('#z-sk-gx'));
  assert.equal(await red(page), '');
  await s.close();
});

test('Sketch: Esc in the length field takes its red note away with the wrong text; a red note about something else stays', async () => {
  const s = await open([boxes('RedEsc', WALLS)]), { page } = s, field = page.locator('#z-sk-len');
  const wrong = async (text) => { await field.click(); await page.keyboard.type(text); await page.keyboard.press('Enter'); };
  await sketch(s);
  await s.clickAt([3, 2, 1]);
  await wrong('2..5');
  assert.match(await red(page), /^Type the length/);
  await esc(page);
  assert.deepEqual([await red(page), await field.inputValue(), await drawing(page)], ['', '', { lines: 0, at: 1, tool: 'line' }]);
  await s.clickAt([3, 2, 7]);
  assert.deepEqual([await red(page), (await drawing(page)).at], ['', 2], 'on by clicks');
  await page.keyboard.press('Enter');
  // refused by a click, the keyboard on the model then: Esc drops the point, and the text with it
  await s.clickAt([6, 2, 1]);
  await page.keyboard.type('2..5');
  await s.clickAt([6, 2, 7]);
  assert.match(await red(page), /^Type the length/);
  await esc(page);
  assert.deepEqual([await red(page), await field.inputValue(), (await drawing(page)).at], ['', '', 0]);
  // a rectangle's size, and Pick edge's offset
  await page.click('#z-form [data-tool="rect"]');
  await s.clickAt([5, 2, 2]);
  await wrong('3 x');
  assert.match(await red(page), /^Type the rectangle's size/);
  await esc(page);
  assert.deepEqual([await red(page), await field.inputValue()], ['', '']);
  await page.click('#z-form [data-tool="edge"]');
  await pointTo(page, [5, 2, 9.95]);
  await wrong('50');
  assert.equal(await red(page), 'At that offset the line is off the face.');
  await field.click();
  await esc(page);
  assert.deepEqual([await red(page), await field.inputValue()], ['', '']);
  // the grid's spacing, and what a tool says: not the length's
  await page.click('#z-form [data-tool="line"]');
  await page.locator('#z-sk-gx').click();
  await page.keyboard.type('abc');
  await page.keyboard.press('Enter');
  assert.match(await red(page), /^Type the grid's spacing/);
  await field.click();
  await page.keyboard.type('2..');
  await esc(page);
  assert.match(await red(page), /^Type the grid's spacing/);
  await page.click('#z-form [data-tool="dwg"]');
  await s.clickAt([6, 2, 6]);
  assert.match(await red(page), /^Add a drawing/);
  await page.click('#z-form [data-tool="line"]');
  await field.click();
  await page.keyboard.type('2..');
  await esc(page);
  assert.match(await red(page), /^Add a drawing/);
  await s.close();
});

test('Sketch: a red note left behind by one sketch goes in the next as well; a red note about something else stays when a length is typed', async () => {
  const s = await open([boxes('Red2', WALLS)]), { page } = s;
  await sketch(s);
  await s.clickAt([3, 2, 1]);
  await page.keyboard.type('2..5');
  await page.keyboard.press('Enter');
  await page.click('#z-form [data-za="cancel"]');
  await sketch(s);
  await s.clickAt([3, 2, 1]);
  assert.match(await red(page), /^Type the length/);
  await page.keyboard.type('2');
  assert.equal(await red(page), '');
  // wrong once more, then something else is said: Pick line with no drawing in the scene
  await page.keyboard.type('..');
  await page.keyboard.press('Enter');
  assert.match(await red(page), /^Type the length/);
  await page.click('#z-form [data-tool="dwg"]');
  await s.clickAt([6, 2, 6]);
  assert.match(await red(page), /^Add a drawing/);
  await page.click('#z-form [data-tool="line"]');
  await s.clickAt([5, 2, 1]);
  await page.keyboard.type('2');
  assert.match(await red(page), /^Add a drawing/);
  await s.close();
});

test('Sketch: Enter presses Finish when Tab has gone to it; anywhere else it ends the line, as before', async () => {
  const s = await open([boxes('Enter', WALLS)]), { page } = s;
  await sketch(s);
  await line(s, 3, false);
  await tabTo(page, 'cancel');
  await page.keyboard.press('Enter');
  assert.deepEqual(await drawing(page), { lines: 1, at: 0, tool: 'line' }, 'on Cancel: the line ended, the sketch on');
  await line(s, 6, false);
  await tabTo(page, 'finish');
  await page.keyboard.press('Enter');
  await s.settled();
  assert.deepEqual([await drawing(page), await zoneAreas(page)], [null, [30, 30, 40]], 'Finish, the line being drawn with it');
  // Edit sketch, + Select more on: Finish is still Finish
  await page.click('#z-list li:first-child [data-za="edit"]');
  await page.click('#z-form [data-cut="sel"]');
  assert.equal(await page.evaluate(() => window.viewer.sketch().picking), true);
  await tabTo(page, 'finish');
  await page.keyboard.press('Enter');
  await s.settled();
  assert.deepEqual([await drawing(page), await zoneAreas(page)], [null, [30, 30, 40]]);
  await s.close();
});

test('drawing on an Area: its red note about a length goes too, and Enter presses its Finish', async () => {
  const s = await open([boxes('OnArea', WALLS)]), { page } = s;
  await s.card('areas');
  await s.look([0, 0, 0], [10, 2, 10]);
  await s.clickAt([5, 2, 5]);
  await page.waitForFunction(() => window.viewer.areas().length === 1);
  await page.click('#a-cut');
  await s.clickAt([5, 2, 5]);
  await s.clickAt([3, 2, 0]);
  await pointTo(page, [3, 2, 8]);
  await page.keyboard.type('10..');
  await page.keyboard.press('Enter');
  assert.equal(await red(page, '#a-note'), 'Type the length in metres, as 2.5.');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  assert.equal(await page.textContent('#a-note'), '');
  await page.keyboard.press('Enter');
  assert.equal((await drawing(page)).at, 2);
  await tabTo(page, 'finish');
  await page.keyboard.press('Enter');
  await s.settled();
  assert.deepEqual([await drawing(page), await page.evaluate(() => window.viewer.areas().length)], [null, 2]);
  await s.close();
});
