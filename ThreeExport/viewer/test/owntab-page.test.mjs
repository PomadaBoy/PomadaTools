// Tab in own parameters: from field to field, Shift+Tab back, over the rows' small buttons, whatever kind the fields are
// and whatever is selected; what is typed at once stays, and the shortcuts leave it alone. Opens dist/pb-viewer.
//   node build.mjs && node --test test/owntab-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open } = pages('owntab');
before(up);
after(down);

const WALLS = [
  { id: 1, name: 'wall', at: [0, 0, 0], size: [1, 2, 2] },
  { id: 2, name: 'column', at: [6, 0, 0], size: [1, 2, 1] },
];
/** Where the keyboard is: the parameter whose field has it, else what the button there does or is called. */
const on = (page) => page.evaluate(() => {
  const a = document.activeElement;
  if (a === document.body) return 'nowhere';
  if (a.matches('.own-in')) return a.closest('tr').dataset.name;
  return a.dataset.ownAct ?? a.dataset.a ?? a.title ?? a.id;
});
/** Tab (or Shift+Tab), and what follows a moment later: the group drawn again after the field was left. */
const tab = async (page, key = 'Tab') => { await page.keyboard.press(key); await page.waitForTimeout(40); return on(page); };
const looks = async (s) => Object.values(await s.looks());
/** A parameter of each kind made with + Add, and one more of text. */
const KINDS = [['Pour', 'text'], ['Weight', 'number'], ['Done', 'yesno'], ['Day', 'date'], ['Status', 'list'], ['Note', 'text']];
async function everyKind(s) {
  for (const [name, kind] of KINDS) {
    await s.page.click('.own [data-own-act="add"]');
    await s.page.fill('.own-add [name="name"]', name);
    await s.page.selectOption('.own-add [name="kind"]', kind);
    if (kind === 'list') await s.page.fill('.own-add [name="list"]', 'open\nready');
    await s.page.click('.own-add button[type="submit"]');
  }
}
/** A value typed in each field, Tab from one to the next; then back with Shift+Tab. */
async function through(page) {
  const names = KINDS.map(([n]) => n), typed = ['hh ready', '12.5', 'Yes', '3.12.2026', 'ready', 'hide it'];
  await page.click('.own tr[data-name="Pour"] .own-in');
  await page.keyboard.press('Control+a');
  const way = [await on(page)];
  for (const [i, text] of typed.entries()) {
    await page.keyboard.type(text);
    if (i < names.length - 1) way.push(await tab(page));
  }
  assert.deepEqual(way, names);
  await page.waitForTimeout(60);
  const back = [];
  for (let i = 1; i < names.length; i++) back.push(await tab(page, 'Shift+Tab'));
  assert.deepEqual(back, names.slice(0, -1).reverse());
}
const VALUES = { Pour: 'hh ready', Weight: '12.5', Done: 'Yes', Day: '2026-12-03', Status: 'ready', Note: 'hide it' };

test('three text parameters: one Tab from Pour to Status, what is typed at once is in it and hides nothing; from the last on, and + Add, Manage and Import are reached', async () => {
  const s = await open([boxes('Three', WALLS)]), { page } = s;
  await s.clickAt([0.5, 2, 1]);
  for (const n of ['Pour', 'Status', 'Note']) await s.own(n);
  await page.click('.own tr[data-name="Pour"] .own-in');
  await page.keyboard.type('first');
  await page.keyboard.press('Tab');
  await page.keyboard.type('hh ready');   // at once, the group not drawn again yet for the field left
  await page.waitForTimeout(80);
  assert.deepEqual([await on(page), await page.inputValue('.own tr[data-name="Status"] .own-in'), await looks(s)], ['Status', 'hh ready', ['shown', 'shown']]);
  assert.deepEqual(await s.values(), { 'm1/u-1': { Pour: 'first' } });
  // left, it is taken; the value there is replaced then, as in any form: Tab marks it
  assert.equal(await tab(page), 'Note');
  assert.deepEqual(await s.values(), { 'm1/u-1': { Pour: 'first', Status: 'hh ready' } });
  assert.equal(await tab(page, 'Shift+Tab'), 'Status');
  await page.keyboard.type('open');
  assert.equal(await tab(page, 'Shift+Tab'), 'Pour');
  await page.keyboard.type('second');
  assert.equal(await tab(page), 'Status');
  await page.waitForTimeout(80);
  await page.keyboard.type('done');
  await page.keyboard.press('Enter');
  assert.deepEqual(await s.values(), { 'm1/u-1': { Pour: 'second', Status: 'done' } });
  // on from the last: something of the page after the fields; back over the first: the group's own buttons
  await page.click('.own tr[data-name="Note"] .own-in');
  const next = await tab(page);
  assert.ok(!['nowhere', 'Pour', 'Status', 'Note', 'clear'].includes(next), next);
  await page.click('.own tr[data-name="Pour"] .own-in');
  assert.deepEqual([await tab(page, 'Shift+Tab'), await tab(page, 'Shift+Tab'), await tab(page, 'Shift+Tab')], ['import', 'manage', 'add']);
  await s.close();
});

test('every kind of parameter, for one element and for several: field to field and back, each value taken', async () => {
  const s = await open([boxes('Kinds', WALLS)]), { page } = s;
  await s.clickAt([0.5, 2, 1]);
  await everyKind(s);
  await through(page);
  assert.deepEqual(await s.values(), { 'm1/u-1': VALUES });
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.down('Control');
  await s.clickAt([6.5, 2, 0.5]);
  await page.keyboard.up('Control');
  assert.equal((await page.evaluate(() => window.viewer.state())).selection.length, 2);
  await page.click('.own tr[data-name="Pour"] .own-in');
  await page.keyboard.type('both');
  assert.equal(await tab(page), 'Weight');
  await through(page);
  assert.deepEqual(await s.values(), { 'm1/u-1': VALUES, 'm1/u-2': VALUES });
  await s.close();
});

test('the same in a Zone\'s Values and for an Area', async () => {
  const s = await open([boxes('Zone', WALLS)]), { page } = s;
  await s.heights(0, 3);
  await page.click('#z-list li [data-za="values"]');
  await everyKind(s);
  await through(page);
  assert.equal(await page.inputValue('.own tr[data-name="Note"] .own-in'), 'hide it');
  assert.ok((await looks(s)).every((l) => l === 'shown'));
  // an Area: the wall's top marked, then clicked
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await s.card('areas');
  if (await page.getAttribute('#a-mark', 'aria-pressed') !== 'true') await page.click('#a-mark');
  await page.waitForTimeout(450);
  await s.clickAt([0.5, 2, 1]);
  assert.equal((await page.evaluate(() => window.viewer.areas())).length, 1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(450);
  await s.clickAt([0.5, 2, 1]);
  assert.match(await page.textContent('#panel h2'), /m²/);
  await through(page);
  assert.deepEqual((await page.evaluate(() => window.viewer.areas()))[0].own, VALUES);
  await s.close();
});

test('a click on a small button takes the value of the field left and does its work; half a word taken back with Esc is no value', async () => {
  const s = await open([boxes('Click', WALLS)]), { page } = s;
  await s.clickAt([0.5, 2, 1]);
  await s.own('Pour');
  await s.own('Status', 'open');
  await page.fill('.own tr[data-name="Pour"] .own-in', 'first');
  await page.hover('.own tr[data-name="Status"] th');
  await page.click('.own tr[data-name="Status"] [data-a="colour"]');
  assert.deepEqual(await s.values(), { 'm1/u-1': { Pour: 'first', Status: 'open' } });
  assert.equal((await page.evaluate(() => window.viewer.state())).colour?.field ?? await page.inputValue('#cb-field'), 'Status');
  await page.fill('.own tr[data-name="Pour"] .own-in', 'second');
  await page.click('.own tr[data-name="Status"] .own-clear');
  assert.deepEqual(await s.values(), { 'm1/u-1': { Pour: 'second' } });
  // typed as the group is drawn again: Esc leaves what was there, and half a word is taken nowhere
  await page.click('.own tr[data-name="Pour"] .own-in');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('third');
  await page.keyboard.press('Tab');
  await page.keyboard.type('hal');
  await page.waitForTimeout(80);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
  assert.deepEqual(await s.values(), { 'm1/u-1': { Pour: 'third' } });
  await s.close();
});
