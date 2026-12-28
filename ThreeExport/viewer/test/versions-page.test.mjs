// A file replaced more than once, in the page: Ctrl+Z goes back one version at a time, and what was done between
// (an Area, a Zone, an own value, Hide, Isolate) in its order; so does "Back to the previous version" in Files; taken out
// and put back in between; what only one version has is hidden there again; what the versions kept take.
//   node build.mjs && node --test test/versions-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open } = pages('versions');
before(up);
after(down);

const slab = (long) => ({ id: 1, name: 'slab', category: 'Floors', at: [0, 0, 0], size: [long, 2, 5] });
const box = (id, name, x) => ({ id, name, at: [x, 0, 0], size: [1, 4, 5] });
/** Four versions: the slab 10, 12, 14, 16 m long; the wall in all of them, the others each in one. */
const versions = (name) => [
  boxes(name, [slab(10), box(2, 'wall', 20), box(3, 'old', 24)], { file: `${name} 1` }),
  boxes(`${name} v2`, [slab(12), box(2, 'wall', 20), box(4, 'column', 28)], { file: `${name} 2` }),
  boxes(`${name} v3`, [slab(14), box(2, 'wall', 20), box(5, 'beam', 32)], { file: `${name} 3` }),
  boxes(`${name} v4`, [slab(16), box(2, 'wall', 20), box(6, 'stair', 36)], { file: `${name} 4` }),
];
const free = (page) => page.evaluate(() => document.activeElement?.blur());
/** All that a step may change: the version, what is there, how each looks, Areas with their m², Zones, own values. */
const state = (page) => page.evaluate(() => {
  const v = window.viewer, by = (list) => list.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return {
    files: v.models().map((m) => m.name), back: v.models().map((m) => m.previous), out: v.removed().map((f) => f.name),
    looks: by([...v.zoneOf().filter((e) => !e.cut), ...v.parts(), ...v.areas()].map((e) => [e.key, e.look])),
    areas: by(v.areas().map((a) => [a.id, Math.round(a.net * 1e4) / 1e4])), zones: v.zones().zones.map((z) => z.name),
    own: by([...v.elements(), ...v.parts()].filter((e) => Object.keys(e.own).length).map((e) => [e.key, JSON.stringify(e.own)])),
    m3: Math.round(1e4 * v.elements().reduce((t, { box: [a, b] }) => t + (b[0] - a[0]) * (b[1] - a[1]) * (b[2] - a[2]), 0)) / 1e4,
  };
});
/** The page once it is as wanted, or as it is after a while. */
async function until(page, want) {
  for (let i = 0; i < 40; i++) {
    await page.evaluate(() => window.viewer.recut());
    const now = await state(page);
    if (JSON.stringify(now) === JSON.stringify(want)) return now;
    await page.waitForTimeout(100);
  }
  return state(page);
}
async function replace(s, file, at = 1) {
  await s.card('files');
  const n = await s.page.textContent('#fl-note');
  await Promise.all([s.page.waitForEvent('filechooser').then((c) => c.setFiles(file)), s.page.click(`#fl-list li:nth-child(${at}) [data-a="replace"]`)]);
  await s.page.waitForFunction((was) => { const t = document.querySelector('#fl-note').textContent; return t !== was && /^Replaced/.test(t); }, n);
  await s.settled();
}
/** What is at a point hidden (or isolated: 'hi'), by Revit's keys. */
async function hide(s, p, keys = 'hh') {
  await free(s.page);
  await s.page.keyboard.press('Escape');
  await s.page.waitForTimeout(420);
  await s.clickAt(p);
  for (const k of keys) await s.page.keyboard.press(k);
  await s.page.keyboard.press('Escape');
}
async function mark(s, p) {
  await s.card('areas');
  if (await s.page.getAttribute('#a-mark', 'aria-pressed') !== 'true') await s.page.click('#a-mark');
  await s.page.waitForTimeout(420);
  await s.clickAt(p);
  await s.page.click('#a-close');
  await s.settled();
}
async function value(s, p, name, text, add) {
  await free(s.page);
  await s.page.keyboard.press('Escape');
  await s.page.waitForTimeout(420);
  await s.clickAt(p);
  if (add) await s.own(name, text); else await s.type(name, text);
  await free(s.page);
}
/** Each done one after the other, the state before each kept; then taken back with undo(kind) one by one, each compared. */
async function thereAndBack(s, steps, undo) {
  const was = [];
  for (const [what, act] of steps) { was.push([what, await state(s.page)]); await act(); }
  const last = await state(s.page);
  assert.notDeepEqual(last, was.at(-1)[1], 'the last step did something');
  while (was.length) {
    const [what, want] = was.pop();
    await undo(what);
    assert.deepEqual(await until(s.page, want), want, `${what} taken back`);
  }
}
const ctrlZ = (s) => async () => { await free(s.page); await s.page.keyboard.press('Control+z'); };
const opened = async (name, others = []) => { const v = versions(name), s = await open([v[0], ...others], { viewport: { width: 1500, height: 900 } }); await s.look([0, 0, 0], [40, 4, 5]); return { s, v }; };

test('an Area marked, then Replace twice: the second Ctrl+Z brings the first version back, the Area stays; the next takes the Area', async () => {
  const { s, v } = await opened('Two');
  await thereAndBack(s, [['the Area', () => mark(s, [5, 2, 2])], ['the first Replace', () => replace(s, v[1])], ['the second Replace', () => replace(s, v[2])]], ctrlZ(s));
  assert.equal((await state(s.page)).back[0], null);
  // one more: nothing is left, nothing happens
  const now = await state(s.page);
  await ctrlZ(s)();
  await s.page.waitForTimeout(200);
  assert.deepEqual(await state(s.page), now);
  await s.close();
});

test('four versions with an Area, own values, Hide, Isolate and a Zone between them: each Ctrl+Z takes back one of them, in their order', async () => {
  const { s, v } = await opened('Four');
  await thereAndBack(s, [
    ['the Area', () => mark(s, [5, 2, 2])],
    ['the value and its parameter', async () => value(s, [20.5, 4, 2], 'Pour', 'P1', true)],
    ['Hide of what only version 1 has', () => hide(s, [24.5, 4, 2])],
    ['the first Replace', () => replace(s, v[1])],
    ['the Zone', () => s.heights(1, 5)],
    ['Hide of what only version 2 has', () => hide(s, [28.5, 4, 2])],
    ['the second Replace', () => replace(s, v[2])],
    ['a value typed over', () => value(s, [20.5, 4, 2], 'Pour', 'P3', false)],
    ['Hide of the wall\'s part', () => hide(s, [20.5, 4, 2])],
    ['Isolate of the slab\'s part', () => hide(s, [13, 1.5, 5], 'hi')],
    ['the third Replace', () => replace(s, v[3])],
    ['the second Area', () => mark(s, [15, 1.5, 5])],
  ], async (what) => { await ctrlZ(s)(); if (/parameter$/.test(what)) { await s.page.waitForTimeout(100); await ctrlZ(s)(); } });   // (two steps: the value, then its parameter)
  await s.close();
});

test('Back to the previous version in Files goes back one version at a time; what was done since stays, and Ctrl+Z goes on from there', async () => {
  const { s, v } = await opened('Back');
  const back = async () => { await s.card('files'); await s.page.click('#fl-list li:first-child [data-a="back"]'); };
  await hide(s, [24.5, 4, 2]);
  const one = await state(s.page);
  await replace(s, v[1]);
  await hide(s, [28.5, 4, 2]);
  const two = await state(s.page);
  await replace(s, v[2]);
  await replace(s, v[3]);
  await mark(s, [5, 2, 2]);
  await back();
  await s.page.waitForFunction(() => window.viewer.models()[0].name === 'Back 3');
  await s.settled();
  assert.deepEqual([(await state(s.page)).areas, (await state(s.page)).back], [[['A1', 70]], ['Back 2']]);
  await back();
  let want = { ...two, looks: [...two.looks, ['m1/u-1#a1', 'shown']].sort((a, b) => (a[0] < b[0] ? -1 : 1)), areas: [['A1', 60]] };
  assert.deepEqual(await until(s.page, want), want, 'version 2, the column hidden in it, and the Area marked since');
  await ctrlZ(s)();   // the Area, the last change
  assert.deepEqual(await until(s.page, two), two);
  await ctrlZ(s)();   // the column shown again
  want = { ...two, looks: two.looks.map(([k]) => [k, 'shown']) };
  assert.deepEqual(await until(s.page, want), want);
  await back();
  assert.deepEqual(await until(s.page, one), one, 'version 1, with what was hidden in it');
  assert.equal(await s.page.locator('#fl-list [data-a="back"]').count(), 0);
  await ctrlZ(s)();
  await s.page.waitForTimeout(200);
  assert.deepEqual((await state(s.page)).looks.map(([, l]) => l), ['shown', 'shown', 'shown']);
  await s.close();
});

test('taken out after two Replaces and put back, by its button or Ctrl+Z: Ctrl+Z goes on through the versions, and Hide in the other file', async () => {
  for (const how of ['button', 'Ctrl+Z']) {
    const name = `Out ${how === 'button' ? 1 : 2}`, { s, v } = await opened(name, [boxes(`Other ${name}`, [{ id: 9, name: 'block', at: [44, 0, 0], size: [2, 2, 2] }])]), was = [];
    await s.look([0, 0, 0], [46, 4, 5]);
    for (const act of [() => hide(s, [45, 2, 1]), () => replace(s, v[1]), () => hide(s, [28.5, 4, 2]), () => replace(s, v[2])]) { was.push(await state(s.page)); await act(); }
    const three = await state(s.page);
    await s.card('files');
    await s.page.click('#fl-list li:nth-child(1) [data-a="remove"]');
    await s.page.waitForFunction(() => window.viewer.models().length === 1);
    if (how === 'button') await s.page.click('#fl-list [data-a="putback"]'); else await ctrlZ(s)();
    assert.deepEqual(await until(s.page, three), three, `put back by ${how}`);
    while (was.length) { const want = was.pop(); await ctrlZ(s)(); assert.deepEqual(await until(s.page, want), want, `${was.length} steps left`); }
    await s.close();
  }
});

test('a Hide made while a file was out, or in a newer version, is taken back alone: what was hidden in the file, or the version, that is back stays', async () => {
  const { s, v } = await opened('Since', [boxes('Other since', [{ id: 9, name: 'block', at: [44, 0, 0], size: [2, 2, 2] }])]);
  await s.look([0, 0, 0], [46, 4, 5]);
  await s.heights(1, 5);
  await hide(s, [24.5, 4, 2]);   // a part
  const one = await state(s.page);
  assert.equal(one.looks.filter(([, l]) => l === 'hidden').length, 1);
  // taken out, put back by its button
  await s.card('files');
  await s.page.click('#fl-list li:nth-child(1) [data-a="remove"]');
  await s.page.waitForFunction(() => window.viewer.models().length === 1);
  await hide(s, [45, 1, 2]);
  await s.card('files');
  await s.page.click('#fl-list [data-a="putback"]');
  await s.page.waitForFunction(() => window.viewer.models().length === 2);
  await s.settled();
  assert.equal((await state(s.page)).looks.filter(([, l]) => l === 'hidden').length, 2);
  await ctrlZ(s)();
  assert.deepEqual(await until(s.page, one), one);
  // the version before, by its button
  await replace(s, v[1]);
  await hide(s, [45, 1, 2]);
  await s.card('files');
  await s.page.click('#fl-list li:nth-child(1) [data-a="back"]');
  await s.page.waitForFunction(() => window.viewer.models()[0].previous === null);
  await s.settled();
  await ctrlZ(s)();
  assert.deepEqual(await until(s.page, one), one);
  await s.close();
});

test('a part hidden, its Zone removed, then Replace: with the version and the Zone back the part is hidden, and Ctrl+Z shows it before the Zone goes', async () => {
  const { s, v } = await opened('Gone');
  await thereAndBack(s, [
    ['the Zone', () => s.heights(1, 5)],
    ['Hide of its part', () => hide(s, [20.5, 4, 2])],
    ['the Zone removed', async () => { await s.card('zones'); await s.page.click('#z-list [data-za="remove"]'); await s.settled(); }],
    ['the Replace', () => replace(s, v[1])],
  ], ctrlZ(s));
  await s.close();
});

test('Isolate, Replace, Show all, back by the button in Files: all is shown; the bar\'s own Undo takes nothing from the version before', async () => {
  const { s, v } = await opened('All');
  const back = async () => { await s.card('files'); await s.page.click('#fl-list li:first-child [data-a="back"]'); await s.page.waitForFunction(() => window.viewer.models()[0].previous === null); await s.settled(); };
  const looks = async () => Object.fromEntries((await state(s.page)).looks);
  await hide(s, [24.5, 4, 2], 'hi');   // only version 1 has it
  await replace(s, v[1]);
  assert.deepEqual(await looks(), { 'm1/u-1': 'shown', 'm1/u-2': 'shown', 'm1/u-4': 'shown' }, 'what was isolated is not there: Isolate is off');
  await back();
  assert.deepEqual(await looks(), { 'm1/u-1': 'hidden', 'm1/u-2': 'hidden', 'm1/u-3': 'shown' });
  await free(s.page);
  await s.page.keyboard.press('h');
  await s.page.keyboard.press('r');   // Show all
  await hide(s, [20.5, 4, 2]);
  await replace(s, v[1]);
  assert.equal(await s.page.isDisabled('#vis-undo'), true, 'its step is of the version before: Ctrl+Z goes back to that first');
  await free(s.page);
  await s.page.keyboard.press('h');
  await s.page.keyboard.press('r');
  assert.equal((await looks())['m1/u-2'], 'shown');
  await back();
  assert.deepEqual(await looks(), { 'm1/u-1': 'shown', 'm1/u-2': 'shown', 'm1/u-3': 'shown' }, 'Show all since goes along');
  await s.close();
});

test('the eye in Files is a step like any other, also when its file was replaced since', async () => {
  const { s, v } = await opened('Eye', [boxes('Other eye', [{ id: 9, name: 'block', at: [44, 0, 0], size: [2, 2, 2] }])]);
  const eye = async () => { await s.card('files'); await s.page.click('#fl-list li:first-child [data-a="eye"]'); };
  await thereAndBack(s, [['the eye', eye], ['the first Replace', () => replace(s, v[1])], ['the eye again', eye], ['the second Replace', () => replace(s, v[2])]], ctrlZ(s));
  await s.close();
});

test('more steps of the eye and Hide than are kept: Ctrl+Z says so once, taking back nothing else; the next goes on with the change before', async () => {
  const { s } = await opened('Many');
  await mark(s, [5, 2, 2]);
  await s.card('files');
  for (let i = 0; i < 52; i++) await s.page.click('#fl-list li:first-child [data-a="eye"]');
  for (let i = 0; i < 50; i++) await ctrlZ(s)();
  const now = await state(s.page);
  assert.equal(now.areas.length, 1);
  await ctrlZ(s)();
  assert.deepEqual(await state(s.page), now);
  assert.match(await s.page.textContent('#hint'), /not kept any more/);
  await ctrlZ(s)();
  await s.settled();
  assert.equal((await state(s.page)).areas.length, 0);
  await s.close();
});

test('every version is kept, packed: what they hold is told', async () => {
  const { s, v } = await opened('Kept');
  const held = () => s.page.evaluate(() => window.viewer.memory().then((m) => [m.held, m.heldGzip]));
  const sizes = [];
  for (const file of v.slice(1)) { await replace(s, file); sizes.push(await held()); }
  assert.ok(sizes[0][0] > 0 && sizes[1][0] > 1.5 * sizes[0][0] && sizes[2][0] > 2.5 * sizes[0][0], JSON.stringify(sizes));
  assert.ok(sizes.every(([, gzip]) => gzip));
  await s.close();
});
