// Zones and Parts in the page (zones.js, partscene.js; words in CONTEXT.md): Zones made in the
// Zones card cut the Elements they cross into Parts, which are drawn, clicked, inspected and
// hidden like Elements; Show Parts / Original / Both; one Undo history; Views keep the switch
// and hidden Parts; Save file keeps the Zones and the page cuts again when it opens.
// Opens tests/out/synthetic.html (written by the C# tests) in headless Chromium.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { readXlsxBook } from '../src/ownimport.js';
import { ringArea } from '../src/sketch.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', '..', 'tests', 'out');
const synthetic = path.join(out, 'synthetic.html');
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

let browser;
before(async () => { browser = await chromium.launch({ args }); });
after(async () => { await browser?.close(); });

async function open(file = synthetic) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', acceptDownloads: true });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(file).href);
  assert.equal(await page.evaluate(() => window.viewer.ready), true);
  await page.waitForSelector('#status', { state: 'hidden' });
  return { page, errors: () => errors.filter((e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e)) };
}

const els = (page) => page.evaluate(() => window.viewer.elements());
const state = (page) => page.evaluate(() => window.viewer.state());
const parts = async (page) => { await page.evaluate(() => window.viewer.recut()); return page.evaluate(() => window.viewer.parts()); };
const zoneOf = (page) => page.evaluate(() => window.viewer.zoneOf());
const zones = (page) => page.evaluate(() => window.viewer.zones());
const note = (page) => page.textContent('#z-note');
/** The names in the list, once it is cut again (the list is drawn after that). */
const names = async (page) => { await page.evaluate(() => window.viewer.recut()); return page.$$eval('#z-list .z-name', (l) => l.map((x) => x.value)); };

/** The Zones card open, + Heights from `from` to `to` (heights as shown: the Survey's). */
async function addHeights(page, from, to) {
  if (!(await page.isVisible('#zones'))) await page.click('#tb-zones');
  await page.click('#z-heights');
  await page.fill('#z-from', String(from));
  await page.fill('#z-to', String(to));
  await page.click('#z-form [type="submit"]');
  return parts(page);
}

/** Clicks across the canvas until a Part is selected: the Part, and where it was clicked. */
async function clickPart(page, zone) {
  const box = await page.locator('#viewport canvas').boundingBox();
  for (let fy = 0.5; fy <= 0.8; fy += 0.03) {
    for (let fx = 0.35; fx <= 0.65; fx += 0.03) {
      const at = { x: box.x + box.width * fx, y: box.y + box.height * fy };
      await page.mouse.click(at.x, at.y);
      const p = (await parts(page)).find((x) => x.selected);
      if (p && (zone === undefined || p.zone === zone)) return { ...p, at };
    }
  }
  throw new Error('no Part found on the canvas');
}

/** Element key -> the sum of its Parts' shares and volumes. */
function byElement(list) {
  const m = new Map();
  for (const p of list) {
    const t = m.get(p.of) ?? { share: 0, volume: 0, n: 0 };
    t.share += p.share;
    t.volume += p.volume;
    t.n++;
    m.set(p.of, t);
  }
  return m;
}

test('+ Heights cuts the Elements it crosses into Parts that add up; Show Parts / Original / Both', async () => {
  const { page, errors } = await open();
  await page.click('#tb-zones');
  assert.ok(await page.isHidden('#z-show'), 'no switch without Zones');
  await page.click('#z-heights');
  // the band starts as the whole model, in the Survey's heights
  assert.equal(await page.inputValue('#z-from'), '98.500');
  assert.equal(await page.inputValue('#z-to'), '116.000');
  const list = await addHeights(page, 100, 105);
  assert.match(await note(page), /^Added Zone 1\. It divides every element it crosses\. Undo$/);
  assert.equal(await page.textContent('#tb-zones-n'), '1');

  const all = await els(page);
  const volumes = new Map(all.map((e) => [e.key, e]));
  const cut = (await zoneOf(page)).filter((z) => z.cut);
  assert.ok(cut.length > 20, `${cut.length} elements cut`);
  const sums = byElement(list);
  assert.equal(sums.size, cut.length, 'each cut element has Parts');
  for (const [key, t] of sums) {
    assert.equal(t.n, 2, 'one band: in it and the rest');
    assert.ok(Math.abs(t.share - 1) < 1e-6, `${key}: shares add up (${t.share})`);
    assert.ok(volumes.has(key));
  }
  // a Part in the Zone and the rest, with the Zone's name; shared numbers marked
  const inZone = list.filter((p) => p.zone === 'z1');
  assert.equal(inZone.length, cut.length);
  assert.ok(inZone.every((p) => p.name === 'Zone 1' && p.source === 'shared' && p.meshes > 0));
  assert.ok(list.filter((p) => p.zone === null).every((p) => p.name === ''));
  // whole Elements in the band count for it
  const whole = (await zoneOf(page)).filter((z) => z.zone === 'z1');
  assert.ok(whole.length > 0, 'some elements lie wholly in the band');
  assert.match(await page.textContent('#z-list li'), new RegExp(`${cut.length} parts, ${whole.length} whole elements`));

  // Show Parts (the default): the cut Elements are not in the scene, their Parts are
  const looks = async () => {
    const z = await zoneOf(page), p = await parts(page);
    return {
      cut: [...new Set(z.filter((x) => x.cut).map((x) => x.look))],
      parts: [...new Set(p.map((x) => x.look))],
    };
  };
  assert.deepEqual(await looks(), { cut: ['hidden'], parts: ['shown'] });
  await openZones(page);
  await page.click('#z-show [data-show="original"]');
  assert.deepEqual(await looks(), { cut: ['shown'], parts: ['hidden'] });
  await openZones(page);
  await page.click('#z-show [data-show="both"]');
  assert.deepEqual(await looks(), { cut: ['shown'], parts: ['shown'] });
  assert.equal(await page.getAttribute('#z-show [data-show="both"]', 'aria-pressed'), 'true');
  await openZones(page);
  await page.click('#z-show [data-show="parts"]');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('a Part is clicked, inspected and hidden by itself; Ctrl+Z; the Zone undone takes its Parts away', async () => {
  const { page, errors } = await open();
  await addHeights(page, 100, 105);
  const p = await clickPart(page, 'z1');
  // the panel: the Element's data, with the Part's Zone and its share of the volume
  assert.match(await page.textContent('#panel .chip'), / · Part$/);
  assert.equal(await page.getAttribute('#panel tr[data-f="Zone"]', 'data-v'), 'Zone 1');
  assert.match(await page.textContent('#panel tr[data-f="Volume"] .val'), /m³ \(shared\)$/);
  // hidden by itself: the other Part of its Element stays
  await page.click('#pk-hide');
  let list = await parts(page);
  const sibling = list.find((x) => x.of === p.of && x.key !== p.key);
  assert.equal(list.find((x) => x.key === p.key).look, 'hidden');
  assert.equal(sibling.look, 'shown');
  assert.equal((await zoneOf(page)).find((z) => z.key === p.of).look, 'hidden', 'its Element is not in the scene');
  await page.keyboard.press('Control+z');
  assert.equal((await parts(page)).find((x) => x.key === p.key).look, 'shown');
  // Undo on the Zone: no Parts, every Element as it was
  await page.keyboard.press('Control+z');
  assert.equal((await parts(page)).length, 0);
  assert.deepEqual([...new Set((await zoneOf(page)).map((z) => `${z.cut}/${z.look}`))], ['false/shown']);
  assert.match(await note(page), /^Undone: Added Zone 1\.$/);
  assert.ok(await page.isHidden('#z-list'));
  assert.deepEqual(errors(), []);
  await page.close();
});

test('the Zones card: + Box from the Box cut divides the selected; rename, reorder, remove, with Undo', async () => {
  const { page, errors } = await open();
  await page.click('#tb-zones');
  await page.click('#z-box');
  assert.match(await note(page), /^Make a Box cut first/);

  // a Box cut around a wall: the zone divides only the selected wall, which lies wholly in it
  const all = await els(page);
  const wall = all.find((e) => e.category === 'Walls');
  const column = all.find((e) => e.category === 'Structural Columns');
  const selectById = async (id) => {
    if (!(await page.isVisible('#filter'))) await page.click('#tb-filter');
    await page.fill('#f-search', String(id));
    await page.locator('#f-search').press('Enter');
    await page.locator('#f-list button[data-i]').first().click();
    await page.click('#f-clear');
    assert.equal((await state(page)).selected, id);
  };
  await selectById(wall.id);
  await page.click('#pick .pk-more[data-act="cut"]');
  await page.click('#pk-menu [data-scope="box"]');
  if (!(await page.isVisible('#zones'))) await page.click('#tb-zones');
  await page.click('#z-box');
  assert.match(await page.textContent('#z-new-size'), /^Box [\d.]+ × [\d.]+ m, [\d.]+ m high$/);
  await page.click('#z-form [type="submit"]');
  assert.match(await note(page), /^Added Zone 1\. It divides the 1 selected element\. Undo$/);
  const z = (await zones(page)).zones[0];
  assert.equal(z.kind, 'box');
  assert.deepEqual(z.only, [wall.key]);
  await parts(page);
  assert.deepEqual((await zoneOf(page)).filter((x) => x.zone || x.cut).map((x) => [x.key, x.zone, x.cut]), [[wall.key, 'z1', false]]);
  // its own Elements: + the selected, − the selected
  await selectById(column.id);
  if (!(await page.isVisible('#zones'))) await page.click('#tb-zones');
  await page.click('#z-list [data-za="add"]');
  assert.match(await note(page), /^Zone 1 divides only its 2 elements\. Undo$/);
  assert.deepEqual((await zones(page)).zones[0].only, [wall.key, column.key]);
  await page.click('#z-list [data-za="add"]');
  assert.match(await note(page), /^The selected are in Zone 1 already\.$/);
  await page.click('#z-list [data-za="drop"]');
  assert.deepEqual((await zones(page)).zones[0].only, [wall.key]);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await zones(page)).zones[0].only, [wall.key, column.key]);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await zones(page)).zones[0].only, [wall.key]);

  // two more: heights, to reorder
  await page.keyboard.press('Escape');
  await addHeights(page, 100, 105);
  await addHeights(page, 103, 110);
  assert.deepEqual(await names(page), ['Zone 1', 'Zone 2', 'Zone 3']);
  // rename: Enter keeps it; a name taken is refused
  await page.fill('#z-list li:nth-child(2) .z-name', 'Ground');
  await page.press('#z-list li:nth-child(2) .z-name', 'Enter');
  assert.match(await note(page), /^Renamed Zone 2 to Ground\. Undo$/);
  assert.ok((await parts(page)).filter((p) => p.zone === 'z2').every((p) => p.name === 'Ground'));
  await page.fill('#z-list li:nth-child(3) .z-name', 'Ground');
  await page.press('#z-list li:nth-child(3) .z-name', 'Enter');
  assert.match(await note(page), /^Another Zone is called that\.$/);
  assert.deepEqual(await names(page), ['Zone 1', 'Ground', 'Zone 3']);

  // where Zones 2 and 3 overlap (103 to 105) the one higher in the list wins: how high their Parts reach
  const survey = 100 - (await zones(page)).zones[1].from;   // Scene y + survey = the height shown
  const reach = async () => {
    const list = await parts(page);
    const ys = (z, i) => list.filter((p) => p.zone === z).map((p) => p.box[i][1] + survey);
    return { z2top: Math.max(...ys('z2', 1)), z3bottom: Math.min(...ys('z3', 0)), keys: list.map((p) => p.key).sort().join() };
  };
  const near = (a, b) => Math.abs(a - b) < 1e-3;
  const before = await reach();
  assert.ok(near(before.z2top, 105) && near(before.z3bottom, 105), `Ground wins: ${before.z2top}, ${before.z3bottom}`);
  await page.click('#z-list li:nth-child(3) [data-za="up"]');
  assert.deepEqual(await names(page), ['Zone 1', 'Zone 3', 'Ground']);
  assert.match(await note(page), /^Moved Zone 3 up\. Undo$/);
  const after = await reach();
  assert.ok(near(after.z2top, 103) && near(after.z3bottom, 103), `Zone 3 wins: ${after.z2top}, ${after.z3bottom}`);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await names(page), ['Zone 1', 'Ground', 'Zone 3']);
  assert.deepEqual(await reach(), before);

  // remove, Undo from the note
  await page.click('#z-list li:nth-child(2) [data-za="remove"]');
  assert.deepEqual(await names(page), ['Zone 1', 'Zone 3']);
  assert.equal((await parts(page)).filter((p) => p.zone === 'z2').length, 0);
  await page.click('#z-note button');
  assert.deepEqual(await names(page), ['Zone 1', 'Ground', 'Zone 3']);
  assert.deepEqual(await reach(), before);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Edit box: a box Zone\'s box with the Box cut\'s arrows, cutting nothing; a side moved by a distance typed or dragged, turned; Finish cuts again, the Zone keeping its name, Elements and hidden Part; Esc leaves it; Ctrl+Z', async () => {
  const { page, errors } = await open();
  const all = await els(page);
  const wall = all.find((e) => e.category === 'Walls');
  const selectById = async (id, text = null) => {
    if (!(await page.isVisible('#filter'))) await page.click('#tb-filter');
    await page.fill('#f-search', String(id));
    await page.locator('#f-search').press('Enter');
    await (text ? page.locator('#f-list button[data-k]', { hasText: text }) : page.locator('#f-list button[data-i]')).first().click();   // a Part: by its key
    await page.click('#f-clear');
  };
  // a box zone around a wall (it divides only the wall, wholly in it); the Box cut taken away
  await selectById(wall.id);
  await page.click('#pick .pk-more[data-act="cut"]');
  await page.click('#pk-menu [data-scope="box"]');
  await page.click('#tb-zones');
  await page.click('#z-box');
  await page.click('#z-form [type="submit"]');
  await page.click('#vis-cuts');
  await page.keyboard.press('Escape');
  const name = page.locator('#z-list li[data-id="z1"] .z-name');
  await name.fill('Pour A');
  await name.press('Enter');
  const made = (await zones(page)).zones[0];
  let z = made;
  assert.deepEqual([z.kind, z.name, z.only], ['box', 'Pour A', [wall.key]]);
  assert.deepEqual((await zoneOf(page)).find((x) => x.key === wall.key), { key: wall.key, zone: 'z1', cut: false, look: 'shown' });

  // Edit box: only this zone, Finish first; its box with seven arrows; nothing cut away
  await page.click('#z-list li[data-id="z1"] [data-za="edit-box"]');
  let b = await page.evaluate(() => window.viewer.boxEdit());
  assert.deepEqual([b.id, b.min, b.max, b.angle], ['z1', z.min, z.max, 0]);
  assert.equal((await page.evaluate(() => window.viewer.handles())).filter((h) => h.kind === 'zone-box').length, 7);
  const c = (await state(page)).cuts;
  assert.deepEqual([c.planes.length, c.box], [0, null], 'not a cut');
  assert.equal(await page.isVisible('#tb-cuts-n'), false);
  assert.match(await page.textContent('#z-form'), /Editing Pour A/);
  assert.equal(await page.isVisible('#z-box'), false, 'only its commands');
  assert.ok((await page.locator('#z-form [data-za="finish-box"]').boundingBox()).y < (await page.locator('#z-box-turn').boundingBox()).y, 'Finish first');
  assert.match(await page.textContent('#z-box-size'), /^Box [\d.]+ × [\d.]+ m, [\d.]+ m high$/);
  // the arrow along the wall's length clicked: 2 m in, typed
  const k = wall.box[1][0] - wall.box[0][0] >= wall.box[1][2] - wall.box[0][2] ? 0 : 2;
  const arrowOf = async (axis, side) => (await page.evaluate(() => window.viewer.handles())).find((h) => h.kind === 'zone-box' && h.axis === axis && h.side === side);
  const xMax = await arrowOf(k ? 'z' : 'x', 'max');
  await page.mouse.click(...xMax.at);
  await page.fill('#cut-move input', '-2');
  await page.press('#cut-move input', 'Enter');
  b = await page.evaluate(() => window.viewer.boxEdit());
  assert.ok(Math.abs(b.max[k] - (z.max[k] - 2)) < 1e-9, `2 m in: ${b.max[k]}`);
  assert.match(await page.textContent('#z-box-size'), new RegExp(`${(z.max[0] - z.min[0] - (k ? 0 : 2)).toFixed(3)} × ${(z.max[2] - z.min[2] - (k ? 2 : 0)).toFixed(3)} m`));
  // its top dragged up (freely, with Shift): the view does not turn
  const top = await arrowOf('y', 'max');
  const ref = await page.evaluate((id) => window.viewer.screenPoint(id), wall.id);
  await page.keyboard.down('Shift');
  await page.mouse.move(...top.at);
  await page.mouse.down();
  await page.mouse.move(top.at[0], top.at[1] - 40, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  const b2 = await page.evaluate(() => window.viewer.boxEdit());
  assert.ok(b2.max[1] > b.max[1] + 0.1, `top up: ${b.max[1]} -> ${b2.max[1]}`);
  assert.deepEqual(await page.evaluate((id) => window.viewer.screenPoint(id), wall.id), ref, 'no orbit');
  assert.deepEqual((await zones(page)).zones[0].max, z.max, 'the zone as it was until Finish');
  // Finish: the zone takes the box and cuts the wall; its name and Elements kept
  await page.click('#z-form [data-za="finish-box"]');
  assert.match(await note(page), /^Edited Pour A's box\. It keeps its name, values and hidden parts\. Undo$/);
  z = (await zones(page)).zones[0];
  assert.deepEqual([z.name, z.only, z.max, z.angle], ['Pour A', [wall.key], b2.max, 0]);
  assert.equal(await page.evaluate(() => window.viewer.boxEdit()), null);
  assert.equal((await page.evaluate(() => window.viewer.handles())).length, 0, 'the arrows gone');
  assert.equal(await page.isVisible('#z-box'), true);
  await parts(page);
  assert.equal((await zoneOf(page)).find((x) => x.key === wall.key).cut, true, 'the wall reaches past it now: cut');
  const inZone = (await parts(page)).find((p) => p.of === wall.key && p.zone === 'z1');
  assert.ok(inZone);

  // its Part hidden; edited again (turned 5°), Finish: still hidden
  await selectById(wall.id, 'Pour A');
  await page.click('#pk-hide');
  const lookOf = async (key) => (await parts(page)).find((p) => p.key === key)?.look;
  assert.equal(await lookOf(inZone.key), 'hidden');
  await page.keyboard.press('Escape');
  await page.click('#tb-zones');
  await page.click('#z-list li[data-id="z1"] [data-za="edit-box"]');
  await page.fill('#z-box-turn', '5');
  assert.ok(Math.abs((await page.evaluate(() => window.viewer.boxEdit())).angle - 5) < 1e-9);
  await page.click('#z-form [data-za="finish-box"]');
  assert.ok(Math.abs((await zones(page)).zones[0].angle - 5 * Math.PI / 180) < 1e-12);
  await page.waitForFunction((key) => window.viewer.parts().some((p) => p.key === key), inZone.key);
  assert.equal(await lookOf(inZone.key), 'hidden', 'the hidden Part kept');
  // Esc: as it was; nothing changed and Finish: no step
  await page.click('#z-list li[data-id="z1"] [data-za="edit-box"]');
  await page.fill('#z-box-turn', '30');
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.viewer.boxEdit()), null);
  assert.ok(Math.abs((await zones(page)).zones[0].angle - 5 * Math.PI / 180) < 1e-12, 'Esc: not turned');
  await page.click('#z-list li[data-id="z1"] [data-za="edit-box"]');
  await page.click('#z-form [data-za="finish-box"]');
  assert.match(await note(page), /^Pour A's box is as it was\.$/);
  // Ctrl+Z: the turn back; the Part shown again; the box as made
  await page.keyboard.press('Control+z');
  assert.equal((await zones(page)).zones[0].angle, 0);
  assert.equal(await lookOf(inZone.key), 'hidden');
  await page.keyboard.press('Control+z');
  assert.equal(await lookOf(inZone.key), 'shown');
  await page.keyboard.press('Control+z');
  z = (await zones(page)).zones[0];
  assert.deepEqual([z.min, z.max, z.angle, z.name], [made.min, made.max, 0, 'Pour A']);
  await page.waitForFunction((key) => window.viewer.zoneOf().find((x) => x.key === key)?.cut === false, wall.key);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('+ Split: two points on the model, then every 4 m; the segments are Zones', async () => {
  const { page, errors } = await open();
  await page.click('#tb-zones');
  await page.click('#z-split');
  assert.match(await page.textContent('#z-form'), /Click two points on the model/);
  // the tops of the first and the last roof slab along x, where they are on the screen now
  const roofs = (await els(page)).filter((e) => e.category === 'Roofs').sort((a, b) => a.box[0][0] - b.box[0][0]);
  const topOf = (e) => page.evaluate((q) => window.viewer.project(q), [(e.box[0][0] + e.box[1][0]) / 2, e.box[1][1], (e.box[0][2] + e.box[1][2]) / 2]);
  const p1 = await topOf(roofs[0]), p2 = await topOf(roofs.at(-1));
  await page.mouse.click(...p1);
  assert.match(await page.textContent('#z-form'), /Now the second point/);
  await page.mouse.click(...p2);
  assert.match(await page.textContent('#z-form'), /The line is [\d.,]+ m long in plan\./);
  await page.fill('#z-every', '4');
  await page.click('#z-form [type="submit"]');
  const z = (await zones(page)).zones;
  assert.ok(z.length >= 2 && z.every((x) => x.kind === 'segment'), `${z.length} segments`);
  assert.match(await note(page), new RegExp(`^Added Zones 1 to ${z.length}\\. They divide every element they cross\\. Undo$`));
  const list = await parts(page);
  const seen = new Set(list.map((p) => p.zone));
  assert.ok(seen.size >= 2, 'Parts in several segments');
  for (const [, t] of byElement(list)) assert.ok(Math.abs(t.share - 1) < 1e-6);
  // "at" distances, typed with a comma or a dot
  await page.click('#z-split');
  await page.mouse.click(...p1);
  await page.mouse.click(...p2);
  await page.fill('#z-at', 'x');
  await page.click('#z-form [type="submit"]');
  assert.match(await note(page), /^Type the distances/);
  await page.fill('#z-at', '2,5; 5');
  await page.click('#z-form [type="submit"]');
  assert.equal((await zones(page)).zones.length, z.length + 3, 'two cuts, three segments: to 2.5 m, 2.5 to 5 m, from 5 m on');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('a View keeps Show Original and hidden Parts; Save file keeps the Zones and cuts again on open', async () => {
  const { page, errors } = await open();
  const first = await addHeights(page, 100, 105);
  const p = await clickPart(page);
  await page.click('#pk-hide');
  await page.click('#tb-views');
  await viewsOpen(page);
  await page.fill('#v-name', 'Hidden part');
  await page.click('#v-add [type="submit"]');
  // Show Original and the Part shown again, then the View back
  await openZones(page);
  await page.click('#z-show [data-show="original"]');
  await page.keyboard.press('Control+z');
  assert.equal((await parts(page)).find((x) => x.key === p.key).look, 'hidden', 'Show Original: not in the scene');
  await openZones(page);
  await page.click('#z-show [data-show="parts"]');
  assert.equal((await parts(page)).find((x) => x.key === p.key).look, 'shown', 'Undo showed it again');
  await openZones(page);
  await page.click('#z-show [data-show="original"]');
  await viewsOpen(page);
  await page.click('#v-list [data-a="go"]');
  assert.equal(await page.getAttribute('#z-show [data-show="parts"]', 'aria-pressed'), 'true');
  assert.equal((await parts(page)).find((x) => x.key === p.key).look, 'hidden');
  // a View in Show Original
  await openZones(page);
  await page.click('#z-show [data-show="original"]');
  await viewsOpen(page);
  await page.fill('#v-name', 'Original');
  await page.click('#v-add [type="submit"]');
  assert.deepEqual((await page.evaluate(() => window.viewer.viewStates())).map((s) => s.parts), ['parts', 'original']);
  assert.match(await page.textContent('#v-note'), /Save file/);

  // Save file, open the copy: the same Zones and Parts, the Views still work
  await viewsOpen(page);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#v-file')]);
  const saved = path.join(out, 'parts-saved.html');
  await dl.saveAs(saved);
  const was = await zones(page);
  assert.deepEqual(errors(), []);
  await page.close();

  const again = await open(saved);
  assert.deepEqual(await zones(again.page), was);
  const list = await parts(again.page);
  assert.deepEqual(list.map((x) => [x.key, x.zone]).sort(), first.map((x) => [x.key, x.zone]).sort());
  // the saved page opens as it was left: Show Original
  assert.equal(await again.page.getAttribute('#z-show [data-show="original"]', 'aria-pressed'), 'true');
  if (!(await again.page.isVisible('#views'))) await again.page.click('#tb-views');
  await viewsOpen(again.page);
  await again.page.click('#v-list li:first-child [data-a="go"]');
  assert.equal((await parts(again.page)).find((x) => x.key === p.key).look, 'hidden');
  assert.equal(await again.page.getAttribute('#z-show [data-show="parts"]', 'aria-pressed'), 'true');
  assert.deepEqual(again.errors(), []);
  await again.page.close();
});

// ---------- step 3: Parts in Filter, Colour by and Quantities; own values on Parts and Zones ----------
const qto = (page) => page.evaluate(() => window.viewer.qto());
const openZones = async (page) => { if (!(await page.isVisible('#zones'))) await page.click('#tb-zones'); };
/** One panel at a time: Views back, if another took its place. */
const viewsOpen = async (page) => { if (await page.isHidden('#views')) await page.click('#tb-views'); };
const near = (a, b, msg) => assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);

test('Filter: a Part on its own values; the Zone facet; the list names Parts; an Element wholly in a Zone matches it', async () => {
  const { page, errors } = await open();
  const list = await addHeights(page, 100, 105);
  const all = await els(page);
  const cut = (await zoneOf(page)).filter((z) => z.cut).length;
  const inScene = all.length - cut + list.length;
  await page.click('#tb-filter');
  assert.equal(await page.textContent('#f-count'), `${inScene} elements and parts`);
  // the Zone facet: Zone 1 and (none); only Zone 1 left
  const facet = page.locator('#f-facets details[data-facet="zone"]');
  await facet.locator('summary').click();
  assert.deepEqual(await facet.locator('.v').allTextContents(), ['Zone 1', '(none)']);
  await facet.locator('input[value="(none)"]').uncheck();
  const whole = (await zoneOf(page)).filter((z) => z.zone === 'z1').map((z) => z.key);
  const matchedParts = (await parts(page)).filter((p) => p.match);
  assert.ok(matchedParts.length > 0 && matchedParts.every((p) => p.zone === 'z1'));
  assert.deepEqual((await els(page)).filter((e) => e.match).map((e) => e.key).sort(), whole.sort(), 'the elements wholly in Zone 1');
  assert.equal(await page.textContent('#f-count'), `${matchedParts.length + whole.length} of ${inScene} elements and parts`);
  // the list names a Part by its Zone; picked there, it is selected
  const named = page.locator('#f-list button[data-k]').filter({ hasText: '· Zone 1' });
  assert.ok(await named.count() > 0);
  const key = await named.first().getAttribute('data-k');
  await named.first().click();
  assert.deepEqual((await parts(page)).filter((p) => p.selected).map((p) => p.key), [key]);
  assert.equal(await page.getAttribute(`#f-list button[data-k="${key}"]`, 'aria-current'), 'true');
  // a rule on Zone does the same; the search finds the Zone's name
  await page.click('#f-clear');
  await page.click('#f-add');
  await page.fill('#f-rules .rule .r-name', 'Zone');
  await page.fill('#f-rules .rule .r-val', 'Zone 1');
  await page.locator('#f-search').press('Enter');
  assert.equal((await parts(page)).filter((p) => p.match).length, matchedParts.length);
  await page.click('#f-clear');
  await page.fill('#f-search', 'zone 1');
  await page.locator('#f-search').press('Enter');
  assert.equal((await parts(page)).filter((p) => p.match).length, matchedParts.length);
  // Show Original: the Elements alone, as before Zones
  await page.click('#f-clear');
  await openZones(page);
  await openZones(page);
  await page.click('#z-show [data-show="original"]');
  assert.equal(await page.textContent('#f-count'), `${all.length} elements`);
  assert.equal(await page.locator('#f-list button[data-k]').count(), 0);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Quantities and Colour by count each piece once: by Zone, with Show Parts, Both and Original', async () => {
  const { page, errors } = await open();
  const list = await addHeights(page, 100, 105);
  await page.click('#tb-qto');
  const total = async () => { const q = await qto(page); return { n: q.rows.at(-1).n, volume: q.rows.at(-1).cells[q.head.indexOf('Volume (m³)')] }; };
  const parts0 = await total();
  await openZones(page);
  await openZones(page);
  await page.click('#z-show [data-show="original"]');
  const original = await total();
  assert.equal(original.n, (await els(page)).length);
  near(parts0.volume, original.volume, 'the Parts add up to the elements');
  assert.equal(parts0.n, original.n - (await zoneOf(page)).filter((z) => z.cut).length + list.length);
  await openZones(page);
  await page.click('#z-show [data-show="both"]');
  assert.deepEqual(await total(), parts0, 'Show Both: the Parts, not the elements they cut');
  await openZones(page);
  await page.click('#z-show [data-show="parts"]');

  // grouped by Zone alone
  await page.fill('#q-group-add', 'Zone');
  await page.press('#q-group-add', 'Enter');
  await page.click('#q-groups button[data-g="0"]');
  await page.click('#q-groups button[data-g="0"]');
  const q = await qto(page);
  assert.equal(q.head[0], 'Zone');
  const groups = q.rows.filter((r) => r.kind === 'group');
  assert.deepEqual(groups.map((r) => r.cells[0]), ['Zone 1', '(none)']);
  const whole = (await zoneOf(page)).filter((z) => z.zone === 'z1').length;
  assert.equal(groups[0].n, list.filter((p) => p.zone === 'z1').length + whole);

  // Colour by Zone: the legend counts the same
  await page.click('#tb-colour');
  assert.ok(await page.isVisible('#c-quick [data-field="Zone"]'));
  await page.click('#c-quick [data-field="Zone"]');
  const c = (await state(page)).colour;
  assert.equal(c.field, 'Zone');
  assert.deepEqual(c.entries.map((e) => [e.label, e.count]), groups.map((r) => [r.cells[0], r.n]));
  assert.deepEqual(errors(), []);
  await page.close();
});

/** + Add in the details panel: name and kind (and unit). */
async function addParam(page, name, kind, unit) {
  await page.click('#panel .own [data-own-act="add"]');
  await page.fill('#panel .own-add [name="name"]', name);
  await page.selectOption('#panel .own-add [name="kind"]', kind);
  if (unit) await page.fill('#panel .own-add [name="unit"]', unit);
  await page.click('#panel .own-add [type="submit"]');
}
const field = (page, name) => page.locator(`#panel .own tr[data-name="${name}"] .own-in`);
async function typeIn(page, name, text) {
  await field(page, name).fill(text);
  await field(page, name).press('Enter');
}
/** Selects through the results list: the element (Show Original) or its Part named by text. */
async function pick(page, id, text = null) {
  if (!(await page.isVisible('#filter'))) await page.click('#tb-filter');
  await page.fill('#f-search', String(id));
  await page.locator('#f-search').press('Enter');
  const b = text ? page.locator('#f-list button[data-k]').filter({ hasText: text }) : page.locator('#f-list button[data-i]');
  await b.first().click();
  await page.click('#f-clear');
}

test('own values: a Zone\'s typed in the panel; a Part takes its own, else its Zone\'s, else its Element\'s; kept by Save file and Export', async () => {
  const { page, errors } = await open();
  const list = await addHeights(page, 100, 105);
  await page.click('#z-list [data-za="values"]');
  assert.equal(await page.textContent('#panel .chip'), 'Zone');
  assert.equal(await page.textContent('#panel h2'), 'Zone 1');
  await addParam(page, 'Pour', 'number', 'm³');
  await typeIn(page, 'Pour', '1');
  const pourOf = async () => {
    const ps = await parts(page), es = await els(page);
    return { parts: new Map(ps.map((p) => [p.key, p.own.Pour ?? null])), els: new Map(es.map((e) => [e.key, e.own.Pour ?? null])) };
  };
  let pour = await pourOf();
  const z1 = list.filter((p) => p.zone === 'z1'), rest = list.filter((p) => p.zone === null);
  // 1 m³ is all of the Zone's: what is in it takes its share, by volume
  const num = (t) => parseFloat(t), sum = (l) => l.reduce((n, x) => n + x, 0);
  const inZ1 = (p) => [...p.parts].filter(([k]) => z1.some((x) => x.key === k)).map(([, v]) => v);
  assert.ok(inZ1(pour).every((v) => /^[\d.]+ m³$/.test(v)), 'the Parts in Zone 1 take their share of its value');
  assert.ok(rest.every((p) => pour.parts.get(p.key) === null));
  for (const z of await zoneOf(page)) assert.equal(pour.els.get(z.key) != null, z.zone === 'z1', `${z.key}: wholly in Zone 1, or not`);
  const all = sum([...inZ1(pour), ...[...pour.els.values()].filter(Boolean)].map(num));
  assert.ok(Math.abs(all - 1) < 0.01, `${all} m³ in all`);
  const [a, b] = [...z1].sort((x, y) => y.volume - x.volume), ratio = num(pour.parts.get(a.key)) / num(pour.parts.get(b.key));
  assert.ok(Math.abs(ratio / (a.volume / b.volume) - 1) < 0.02, 'by volume');
  assert.equal(await field(page, 'Pour').inputValue(), '1', 'the Zone itself: all of it');
  assert.equal(await page.textContent('#panel .z-in tr[data-t="Pour"] td'), '1 m³');

  // a cut Element's own value: its rest Part takes its share of it; its Part in Zone 1 keeps the Zone's
  const one = z1[0];
  const id = (await els(page)).find((e) => e.key === one.of).id;
  await openZones(page);
  await openZones(page);
  await page.click('#z-show [data-show="original"]');
  await pick(page, id);
  await typeIn(page, 'Pour', '5');
  await openZones(page);
  await page.click('#z-show [data-show="parts"]');
  pour = await pourOf();
  assert.equal(pour.els.get(one.of), '5 m³');
  const left = pour.parts.get(`${one.of}~`), part = 5 * rest.find((p) => p.of === one.of).share;
  assert.ok(/^\d[\d.]* m³$/.test(left) && Math.abs(parseFloat(left) - part) <= 0.005 * part + 1e-9, `the rest takes its share of its Element's: ${left}, not ${part}`);
  const share = (await pourOf()).parts.get(one.key);
  assert.ok(num(share) < 1, `the Zone's (its share: ${share}) wins over the Element's`);
  // the Part's own wins; without one its field says where its value comes from
  await pick(page, id, '· Zone 1');
  assert.equal(await field(page, 'Pour').getAttribute('placeholder'), `${share} (shared) · Zone 1`);
  await typeIn(page, 'Pour', '7');
  assert.equal((await pourOf()).parts.get(one.key), '7 m³');
  // Filter and Quantities read them
  await page.click('#f-add');
  await page.fill('#f-rules .rule .r-name', 'Pour');
  await page.selectOption('#f-rules .rule .r-op', 'has');
  await page.locator('#f-search').press('Enter');
  assert.deepEqual((await parts(page)).filter((p) => p.match).map((p) => p.key).sort(), [...z1.map((p) => p.key), `${one.of}~`].sort());
  await page.click('#f-clear');
  // Ctrl+Z: the Part's value, then the Element's
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  assert.equal((await pourOf()).parts.get(one.key), share);

  // Export to Excel with the values: the Zones sheet
  await openZones(page);
  await page.click('#z-list [data-za="values"]');
  await page.click('#panel .own [data-own-act="manage"]');
  await page.check('#own-exp-values');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#panel [data-own-act="export"]')]);
  const book = await readXlsxBook(new Uint8Array(fs.readFileSync(await dl.path())));
  const zonesSheet = book.find((s) => s.name === 'Zones');
  assert.ok(zonesSheet, 'a Zones sheet');
  assert.ok(zonesSheet.rows.some((r) => r[0] === 'Zone 1' && r[1] === 1));
  const values = book.find((s) => s.name === 'Values');
  assert.ok(values.rows.some((r) => r[0] === one.of && r[3] === 5), 'the Element\'s own value by its key');
  // the Zone's value cleared, then imported back from the file by the Zone's name
  const xlsxFile = path.join(out, 'parts-own.xlsx');
  await dl.saveAs(xlsxFile);
  await page.click('#panel .own [data-own-act="done"]');
  await page.click('#panel .own tr[data-name="Pour"] [data-own-act="clear"]');
  assert.equal((await pourOf()).parts.get(z1[1].key), null);
  await page.setInputFiles('#oi-input', xlsxFile);
  assert.match(await page.textContent('#own-import .oi-sum'), /Zones: 1 zone of this model by name\.$/);
  await page.click('#own-import [data-oi="go"]');
  assert.equal((await pourOf()).parts.get(one.key), share);
  await page.click('#own-import [data-oi="close"]');

  // Save file, open the copy: the Zone's, the Element's and the Part's values are there
  const before = await pourOf();
  if (!(await page.isVisible('#views'))) await page.click('#tb-views');
  await viewsOpen(page);
  const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#v-file')]);
  const file = path.join(out, 'parts-own.html');
  await saved.saveAs(file);
  assert.deepEqual(errors(), []);
  await page.close();
  const again = await open(file);
  await again.page.evaluate(() => window.viewer.recut());
  const ps = await again.page.evaluate(() => window.viewer.parts());
  assert.deepEqual(new Map(ps.map((p) => [p.key, p.own.Pour ?? null])), before.parts);
  assert.deepEqual(again.errors(), []);
  await again.page.close();
});

// ---------- + Sketch: lines drawn on a face ----------
const sketch = (page) => page.evaluate(() => window.viewer.sketch());
const about = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} is not ${b}`);
/** A click (or another mouse action) at the point [x, y] of the sketch's plane. */
async function draw(page, q, how = 'click') {
  const [x, y] = await page.evaluate((p) => window.viewer.sketchAt(p), q);
  await page.mouse[how](x, y);
}
/** + Sketch, then a click on the middle of the top of Element `id` where it is drawn: the sketch. */
async function sketchOn(page, id) {
  if (!(await page.isVisible('#zones'))) await page.click('#tb-zones');
  await page.click('#z-sketch');
  assert.match(await page.textContent('#z-form'), /Click a flat face of an element/);
  const e = (await els(page)).find((x) => x.id === id);
  const at = await page.evaluate((p) => window.viewer.project(p), [(e.box[0][0] + e.box[1][0]) / 2, e.box[1][1], (e.box[0][2] + e.box[1][2]) / 2]);
  await page.mouse.click(at[0], at[1]);
  return sketch(page);
}
/** Frames the elements where they are drawn, with room around them. */
async function frame(page, list) {
  const min = [0, 1, 2].map((i) => Math.min(...list.map((e) => e.box[0][i])) - 3);
  const max = [0, 1, 2].map((i) => Math.max(...list.map((e) => e.box[1][i])) + 3);
  await page.evaluate(([a, b]) => window.viewer.fitBox(a, b), [min, max]);
}

test('+ Sketch on a slab\'s top: short ends carried on, a closed shape; each piece a Zone dividing what is shown; Esc, Backspace, Enter, a double click; one Undo', async () => {
  const { page, errors } = await open();
  // the filter isolates one slab of the top floor
  await page.click('#tb-filter');
  await page.fill('#f-search', '100221');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');
  const slab = (await els(page)).find((e) => e.id === 100221);
  await page.click('#tb-zones');   // docked first: the slab framed in the view as it is while sketching
  await frame(page, [slab]);
  let k = await sketchOn(page, 100221);
  assert.equal(k.element, slab.key);
  // its top, as built: x along Scene x, y north
  assert.deepEqual(k.plane.u.map((x) => +x.toFixed(9)), [1, 0, 0]);
  assert.deepEqual(k.plane.v.map((x) => +x.toFixed(9)), [0, 0, -1]);
  about(k.plane.origin[1], slab.box[1][1], 1e-4, 'on the top');
  assert.deepEqual(k.pieces.map((a) => +a.toFixed(4)), [100]);
  assert.match(await page.textContent('#z-sketch-n'), /Draw a line across the face/);
  assert.equal(await page.isDisabled('#z-form [data-za="finish"]'), true);

  // Esc drops the line being drawn; Backspace takes back a point; Enter ends a line, a single point dropped
  await draw(page, [-2, -4]);
  await draw(page, [2, -4]);
  assert.equal((await sketch(page)).at.length, 2);
  await page.keyboard.press('Escape');
  k = await sketch(page);
  assert.ok(k.on && k.at.length === 0 && k.lines.length === 0, 'the line dropped, still sketching');
  await draw(page, [-2, -4]);
  await draw(page, [2, -4]);
  await page.keyboard.press('Backspace');
  assert.equal((await sketch(page)).at.length, 1);
  await page.keyboard.press('Enter');
  k = await sketch(page);
  assert.ok(k.at.length === 0 && k.lines.length === 0);

  // a line across, ended by Enter; a closed shape, closed on its first point; a short line ended by a double click
  const camera = await page.evaluate(() => window.viewer.camera());
  await draw(page, [-7, 0]);
  await draw(page, [7, 0]);
  await page.keyboard.press('Enter');
  for (const q of [[1, 1], [3, 1], [3, 3], [1, 3], [1, 1]]) await draw(page, q);
  await draw(page, [-3, -2]);
  await draw(page, [-1, -2]);
  await draw(page, [-1, -2], 'dblclick');
  assert.deepEqual(await page.evaluate(() => window.viewer.camera()), camera, 'a double click while sketching does not fit the view');
  k = await sketch(page);
  assert.deepEqual(k.lines.map((l) => [l.points.length, l.closed]), [[2, false], [4, true], [2, false]]);
  assert.equal(k.extensions.length, 2, 'the short line carried on at both ends');
  for (const [got, want] of k.pieces.map((a, i) => [a, [4, 20, 30, 46][i]])) about(got, want, 0.01, 'piece');
  assert.equal(await page.textContent('#z-sketch-n'), '4 pieces: each becomes a zone.');

  await page.click('#z-form [data-za="finish"]');
  assert.equal(await sketch(page), null);
  assert.equal(await page.isVisible('#z-form'), false);
  assert.match(await note(page), /^Added Zones 1 to 4 from Sketch 1\. They divide the 1 element shown\./);
  const zs = (await zones(page)).zones;
  assert.deepEqual(zs.map((z) => [z.name, z.kind, z.sketch, z.only]), [1, 2, 3, 4].map((n) => [`Zone ${n}`, 'sketch', 'Sketch 1', [slab.key]]));
  assert.match((await page.$$eval('#z-list .z-what', (l) => l.map((x) => x.textContent)))[0], /^A piece of Sketch 1, 4\.00 m² Edit sketch1 part/);
  const ps = await parts(page);
  assert.deepEqual(ps.map((p) => p.of), Array(4).fill(slab.key));
  ps.forEach((p, i) => about(p.volume, zs[i].area * 0.3, 1e-3, `${p.name} is its piece times the slab's 0.3 m`));
  about(ps.reduce((n, p) => n + p.share, 0), 1, 1e-9, 'shares');

  // one Undo takes the sketch's Zones away
  await page.keyboard.press('Control+z');
  assert.deepEqual((await zones(page)).zones, []);
  assert.deepEqual(await parts(page), []);

  // nothing selected and no filter, the slab isolated by hand: a sketch divides the one element shown
  const top = await page.evaluate((p) => window.viewer.project(p), [(slab.box[0][0] + slab.box[1][0]) / 2, slab.box[1][1], (slab.box[0][2] + slab.box[1][2]) / 2]);
  await page.mouse.click(top[0], top[1]);
  assert.deepEqual((await state(page)).selection, [100221]);
  await page.keyboard.press('h');
  await page.keyboard.press('i');
  await page.keyboard.press('Escape');
  await page.click('#tb-filter');
  await page.click('#f-clear');
  await page.click('#f-close');
  const s0 = await state(page);
  assert.ok(!s0.filterActive && s0.selection.length === 0 && s0.isolated === 1);
  const line = async (y) => {   // across the 10 m slab and 1 m past it (clear of the Zones panel over the view)
    const on = (await sketchOn(page, 100221)).element;
    await draw(page, [-6, y]);
    await draw(page, [6, y]);
    await page.keyboard.press('Enter');
    await page.click('#z-form [data-za="finish"]');
    return on;
  };
  assert.equal(await line(2), slab.key);
  assert.match(await note(page), /^Added Zones 5 to 6 from Sketch 1\. They divide the 1 element shown\./);
  assert.deepEqual((await zones(page)).zones.map((z) => z.only), [[slab.key], [slab.key]]);

  // nothing selected or left out: the element drawn on (the roof over the slab, shown again)
  await page.keyboard.press('h');
  await page.keyboard.press('r');
  assert.equal((await state(page)).isolated, null);
  const on = await line(-2);
  assert.match(await note(page), /^Added Zones 7 to 8 from Sketch 2\. They divide the element drawn on\./);
  assert.deepEqual((await zones(page)).zones.slice(2).map((z) => z.only), [[on], [on]]);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('+ Sketch: a rectangle past the face is a zone as drawn; what it cuts chosen before Finish: this element, the selected, more of them, all; one that misses them is said', async () => {
  const { page, errors } = await open();
  const all = await els(page);
  const key = (id) => all.find((e) => e.id === id).key;
  const slab = all.find((e) => e.id === 100221);
  await frame(page, [slab, all.find((e) => e.id === 100224)]);
  const topAt = () => page.evaluate((p) => window.viewer.project(p), [(slab.box[0][0] + slab.box[1][0]) / 2, slab.box[1][1], (slab.box[0][2] + slab.box[1][2]) / 2]);
  let top = await topAt();
  await page.mouse.click(top[0], top[1]);
  assert.deepEqual((await state(page)).selection, [100247], 'the roof over it');
  await page.keyboard.press('h');
  await page.keyboard.press('h');
  await page.keyboard.press('Escape');
  await page.mouse.click(top[0], top[1]);
  assert.deepEqual((await state(page)).selection, [100221]);
  let k = await sketchOn(page, 100221);
  const [ox, , oz] = k.plane.origin;
  const Q = (X, Z) => [X - ox, -(Z - oz)];   // the top's plane: x along Scene x, y north
  const xe = slab.box[1][0];   // its edge, where the slab beside it starts
  await page.click('#z-form [data-tool="rect"]');
  // 1 m of it on the slab, 4 m past its edge (over the slab beside it)
  await draw(page, Q(xe - 1, 2.47));
  await draw(page, Q(xe + 4, 4.47));
  k = await sketch(page);
  assert.deepEqual(k.pieces.map((a) => +a.toFixed(4)), [10, 98], 'the rectangle whole, 5 × 2; the slab\'s top less 1 × 2');
  assert.deepEqual(k.shapes, [true, false]);
  assert.equal(await page.textContent('#z-sketch-n'), '2 pieces: each becomes a zone.');
  // the row under Finish: the selected, as it was selected before; this element and all to choose besides
  const row = () => page.$$eval('#z-form [data-cut]', (l) => l.map((b) => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? ' *' : ''}`));
  const shown = `Shown (${all.length - 1})`;   // the roof is hidden: what is shown is a choice too
  assert.deepEqual(await row(), ['This element', 'Selected (1) *', shown, 'All']);
  assert.deepEqual(k.cuts, { id: 'sel', keys: [slab.key] });
  await page.click('#z-form [data-cut="one"]');
  assert.deepEqual([await row(), (await sketch(page)).pieces.length], [['This element *', 'Selected (1)', shown, 'All'], 2], 'the drawing stays');
  assert.ok(await page.isHidden('#z-form [data-za="pick-cut"]'));
  // + Select more: clicks on the model add an element or take it off, and draw nothing
  await page.click('#z-form [data-cut="sel"]');
  await page.click('#z-form [data-za="pick-cut"]');
  assert.match(await page.textContent('#z-form'), /Click elements to add them/);
  const beside = all.find((e) => e.id === 100224), spot = await page.evaluate((p) => window.viewer.project(p), [beside.box[1][0] - 2, beside.box[1][1], (beside.box[0][2] + beside.box[1][2]) / 2]);
  await page.mouse.move(spot[0], spot[1]);
  await page.waitForFunction(() => /click to cut it too$/.test(document.querySelector('#area-tip')?.textContent ?? ''));
  await page.mouse.click(spot[0], spot[1]);
  k = await sketch(page);
  assert.equal(k.cuts.keys.length, 2);
  assert.ok(k.picking && k.cuts.keys.includes(slab.key) && k.at.length === 0 && k.lines.length === 1 && k.pieces.length === 2);
  assert.ok(await page.isHidden('#panel') && await page.isHidden('#pick'), 'neither the details nor the bar over the model');
  assert.deepEqual(await row(), ['This element', 'Selected (2) *', shown, 'All']);
  assert.match(await page.textContent('#area-tip'), /click to leave it out$/);
  await page.waitForTimeout(400);
  await page.mouse.click(spot[0], spot[1]);
  assert.deepEqual((await sketch(page)).cuts.keys, [slab.key]);
  await page.waitForTimeout(400);
  await page.mouse.click(spot[0], spot[1]);
  const added = (await sketch(page)).cuts.keys.find((x) => x !== slab.key);
  // Esc: back to drawing, nothing lost
  await page.keyboard.press('Escape');
  k = await sketch(page);
  assert.ok(k.on && !k.picking && k.pieces.length === 2 && k.cuts.keys.length === 2);
  await page.click('#z-form [data-za="finish"]');
  assert.equal(await sketch(page), null, 'no question');
  assert.match(await note(page), /^Added Zones 1 to 2 from Sketch 1\. They divide the 2 selected elements\. Undo$/);
  assert.ok(await page.isVisible('#panel'), 'the details of the selected back');
  assert.deepEqual((await zones(page)).zones.map((z) => [...z.only].sort()), [[slab.key, added].sort(), [slab.key, added].sort()]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  assert.equal((await zones(page)).zones.length, 0);

  // again, All: every element they cross
  top = await topAt();   // Zones docked beside the view since
  await page.mouse.click(top[0], top[1]);
  k = await sketchOn(page, 100221);
  await page.click('#z-form [data-tool="rect"]');
  await draw(page, Q(xe - 1, 2.47));
  await draw(page, Q(xe + 4, 4.47));
  await page.click('#z-form [data-cut="all"]');
  await page.click('#z-form [data-za="finish"]');
  assert.match(await note(page), /^Added Zones 3 to 4 from Sketch 1\. They divide every element they cross\./);
  const zs = (await zones(page)).zones;
  assert.deepEqual(zs.map((z) => [z.name, z.only, z.on]), [['Zone 3', null, slab.key], ['Zone 4', null, slab.key]]);
  const ps = await parts(page);
  const vol = (id, z) => ps.filter((p) => p.of === key(id) && p.zone === z).reduce((n, p) => n + p.volume, 0);
  // (points clicked on the screen: within a hair of where they were meant)
  about(vol(100221, zs[0].id), 1 * 2 * 0.3, 1e-3, 'the slab under the rectangle');
  about(vol(100221, zs[1].id), 98 * 0.3, 1e-3, 'the rest of its top');
  about(vol(100224, zs[0].id), 4 * 2 * 0.3, 1e-3, 'the slab beside it, cut too');
  about(vol(100148, zs[0].id), 1 * 2 * 0.3, 1e-3, 'and the one under');
  assert.ok(ps.some((p) => p.of === key(100148) && p.zone === zs[1].id), 'by the rest of the top too: all is all');

  // a rectangle that misses the selected slab: said after Finish, with how to go on
  // (its corners well clear of the corners of Zone 3's Parts, which a click within 12 px takes)
  top = await topAt();
  await page.mouse.click(top[0], top[1]);
  k = await sketchOn(page, 100221);
  await page.click('#z-form [data-tool="rect"]');
  await draw(page, Q(3, 1.5));
  await draw(page, Q(5, 3.5));
  k = await sketch(page);
  assert.deepEqual(k.pieces.map((a) => +a.toFixed(4)), [4], 'the shape only: the top, all of it left, is none');
  assert.equal(await page.textContent('#z-sketch-n'), '1 piece: it becomes a zone.');
  await page.click('#z-form [data-za="finish"]');
  assert.match(await note(page), /^Added Zone 5 from Sketch 2\. It does not cross the 1 selected element: every one, in its row, cuts what is there\. Undo$/);
  await page.click('#z-list li[data-id="z5"] [data-za="all"]');
  assert.equal((await zones(page)).zones[2].only, null);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('+ Sketch in the open: a click on no element draws on the level of the grid; its shapes are the zones, dividing every element they cross; Edit sketch there again', async () => {
  const { page, errors } = await open();
  const all = await els(page);
  const lo = [0, 1, 2].map((i) => Math.min(...all.map((e) => e.box[0][i]))), hi = [0, 1, 2].map((i) => Math.max(...all.map((e) => e.box[1][i])));
  const gridY = lo[1] - 0.01;
  // a point of the grid's level beside the model on the camera's side: nothing between
  const cam = await page.evaluate(() => window.viewer.camera());
  const c = [(lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2];
  let d = [cam.position[0] - cam.target[0], cam.position[2] - cam.target[2]];
  d = d.map((x) => x / Math.hypot(...d));
  const R = Math.hypot(hi[0] - lo[0], hi[2] - lo[2]) / 2 + 6;
  const P = [c[0] + d[0] * R, gridY, c[1] + d[1] * R];
  await frame(page, [...all, { box: [P, P] }]);
  if (!(await page.isVisible('#zones'))) await page.click('#tb-zones');
  await page.click('#z-sketch');
  assert.match(await page.textContent('#z-form'), /or empty space to draw in the open on the level of the grid/);
  const at = await page.evaluate((p) => window.viewer.project(p), P);
  await page.mouse.click(at[0], at[1]);
  let k = await sketch(page);
  assert.equal(k.free, true);
  assert.equal(k.element, null);
  assert.deepEqual(await page.$$eval('#z-form [data-cut]', (l) => l.map((b) => [b.dataset.cut, b.getAttribute('aria-pressed')])), [['sel', 'false'], ['all', 'true']], 'no element drawn on');
  about(k.plane.origin[1], gridY, 1e-6, 'on the grid\'s level');
  assert.deepEqual(k.plane.u.map((x) => +x.toFixed(9)), [1, 0, 0]);
  assert.deepEqual(k.pieces, []);
  assert.equal(await page.textContent('#z-sketch-n'), 'Draw a closed shape: a rectangle, or a line back to its first point.');
  assert.equal(await page.isDisabled('#z-form [data-za="finish"]'), true);
  const [ox, , oz] = k.plane.origin;
  const Q = (X, Z) => [X - ox, -(Z - oz)];
  // a line alone makes nothing; a rectangle under the model, 2 × 2 in the slabs' column x 1.29 to 11.29
  await draw(page, Q(0, 0));
  await draw(page, Q(5, 0));
  await page.keyboard.press('Enter');
  assert.deepEqual((await sketch(page)).pieces, []);
  await page.click('#z-form [data-tool="rect"]');
  await draw(page, Q(2, 2));
  await draw(page, Q(4, 4));
  k = await sketch(page);
  assert.deepEqual(k.pieces.map((a) => +a.toFixed(4)), [4]);
  await page.click('#z-form [data-za="finish"]');
  assert.equal(await sketch(page), null);
  assert.match(await note(page), /^Added Zone 1 from Sketch 1\. It divides every element it crosses\./);
  const z = (await zones(page)).zones[0];
  assert.deepEqual([z.only, z.on, z.lines.length], [null, null, 2]);
  const ps = await parts(page);
  for (const id of [100006, 100078, 100151, 100224]) {
    const v = ps.filter((p) => p.of === all.find((e) => e.id === id).key && p.zone === z.id).reduce((n, p) => n + p.volume, 0);
    about(v, 2 * 2 * 0.3, 1e-3, `slab ${id} under it (points clicked: within a hair)`);
  }
  // its label sits on the grid's level; Edit sketch: in the open again, its lines back
  assert.equal((await page.evaluate(() => window.viewer.zoneLabels())).length, 1);
  await page.click('#z-list li [data-za="edit"]');
  k = await sketch(page);
  assert.deepEqual([k.free, k.edit, k.lines.length], [true, 'Sketch 1', 2]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('what + Heights cuts is chosen in its form, what is typed staying; Edit sketch changes it for its zones; Clear all asks, and is one Undo', async () => {
  const { page, errors } = await open();
  const all = await els(page), slab = all.find((e) => e.id === 100221);
  await frame(page, [slab]);
  if (!(await page.isVisible('#zones'))) await page.click('#tb-zones');
  assert.ok(await page.isHidden('#z-clear'), 'nothing to clear');
  await page.click('#z-heights');
  const row = () => page.$$eval('#z-form [data-cut]', (l) => l.map((b) => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? ' *' : ''}`));
  assert.deepEqual(await row(), ['Selected (0)', 'All *']);
  await page.fill('#z-from', '98.5');
  await page.fill('#z-to', '99');
  // Selected with nothing selected: said; a click on the model selects as always, the heights typed stay
  await page.click('#z-form [data-cut="sel"]');
  assert.match(await page.textContent('#z-form'), /Click what to cut in the model; Ctrl\+click for more\./);
  await page.click('#z-form [type="submit"]');
  assert.match(await note(page), /^Nothing is selected to cut/);
  assert.equal((await zones(page)).zones.length, 0);
  const top = await page.evaluate((p) => window.viewer.project(p), [(slab.box[0][0] + slab.box[1][0]) / 2, slab.box[1][1], (slab.box[0][2] + slab.box[1][2]) / 2]);
  await page.mouse.click(top[0], top[1]);
  const [picked] = (await state(page)).selection, pickedKey = all.find((e) => e.id === picked).key;
  assert.deepEqual([await row(), await page.inputValue('#z-from'), await page.inputValue('#z-to')], [['Selected (1) *', 'All'], '98.5', '99']);
  await page.click('#z-form [type="submit"]');
  // (it is the roof, over those heights: said)
  assert.ok(all.find((e) => e.id === picked).box[0][1] > -1);
  assert.match(await note(page), /^Added Zone 1\. It does not cross the 1 selected element: every one, in its row, cuts what is there\. Undo$/);
  assert.deepEqual((await zones(page)).zones[0].only, [pickedKey]);
  // Selected though something is selected, but All chosen
  await page.click('#z-heights');
  await page.click('#z-form [data-cut="all"]');
  await page.fill('#z-from', '99');
  await page.fill('#z-to', '99.5');
  await page.click('#z-form [type="submit"]');
  assert.match(await note(page), /^Added Zone 2\. It divides every element it crosses\./);
  assert.equal((await zones(page)).zones[1].only, null);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.viewer.recut());

  // a sketch on the element drawn on; edited, only what it cuts changed: the same zones, for all
  const on = (await sketchOn(page, picked)).element;
  await draw(page, [-7, 0]);
  await draw(page, [7, 0]);
  await page.keyboard.press('Enter');
  assert.deepEqual(await row(), ['This element *', 'Selected (0)', 'All']);
  await page.click('#z-form [data-za="finish"]');
  const before = (await zones(page)).zones.slice(2);
  assert.deepEqual(before.map((z) => z.only), [[on], [on]]);
  await page.click(`#z-list li[data-id="${before[0].id}"] [data-za="edit"]`);
  assert.deepEqual(await row(), ['This element *', 'Selected (0)', 'All']);
  // Selected: the element drawn on to begin with, and clicks add to it
  await page.click('#z-form [data-cut="sel"]');
  let k = await sketch(page);
  assert.deepEqual([k.picking, k.cuts.keys], [true, [on]]);
  await page.click('#z-form [data-cut="all"]');
  assert.equal((await sketch(page)).picking, false);
  await page.click('#z-form [data-za="finish"]');
  assert.match(await note(page), /^Edited Sketch 1: Zone 3, Zone 4 kept\. They divide every element they cross\. Undo$/);
  assert.deepEqual((await zones(page)).zones.slice(2).map((z) => [z.id, z.only]), before.map((z) => [z.id, null]));
  await page.click('#z-list li[data-id="z4"] [data-za="edit"]');
  assert.deepEqual((await row()).slice(-1), ['All *']);
  await page.keyboard.press('Escape');

  // Clear all: No leaves them; Yes takes all away in one step
  assert.equal(await page.textContent('#z-count'), '4 zones');
  const asked = [];
  page.once('dialog', (d) => { asked.push(d.message()); d.dismiss(); });
  await page.click('#z-clear');
  assert.equal((await zones(page)).zones.length, 4);
  page.once('dialog', (d) => { asked.push(d.message()); d.accept(); });
  await page.click('#z-clear');
  assert.deepEqual(asked, Array(2).fill('Remove all 4 zones? The elements are whole again. Undo brings them back.'));
  assert.equal(await note(page), 'Removed all 4 zones. Undo');
  await page.evaluate(() => window.viewer.recut());
  assert.deepEqual([(await zones(page)).zones, await parts(page), await page.isHidden('#z-clear')], [[], [], true]);
  await page.keyboard.press('Control+z');
  await page.evaluate(() => window.viewer.recut());
  assert.deepEqual((await zones(page)).zones.map((z) => z.name), ['Zone 1', 'Zone 2', 'Zone 3', 'Zone 4']);
  assert.ok((await parts(page)).length > 0);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('a new Zone divides what is shown when some are left out: not the filter\'s hidden matches, not its Ghosts, not one hidden by hand; else every element it crosses', async () => {
  const { page, errors } = await open();
  const all = await els(page);
  // one floor hidden by hand: + Heights divides every other one
  const one = all.findIndex((e) => e.category === 'Floors');
  await page.click('#tb-filter');
  await page.fill('#f-search', 'floors');
  await page.locator('#f-search').press('Enter');
  await page.click(`#f-list button[data-i="${one}"]`);
  await page.fill('#f-search', '');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');
  assert.deepEqual((await state(page)).selection, [all[one].id]);
  await page.keyboard.press('h');
  await page.keyboard.press('h');
  assert.deepEqual((await state(page)).selection, []);
  await addHeights(page, 100, 105);
  assert.match(await note(page), new RegExp(`^Added Zone 1\\. It divides the ${all.length - 1} elements shown\\. Undo$`));
  assert.deepEqual([...(await zones(page)).zones[0].only].sort(), all.map((e) => e.key).filter((k) => k !== all[one].key).sort());
  await page.keyboard.press('Control+z');   // the Zone
  await page.keyboard.press('h');
  await page.keyboard.press('r');           // show all
  assert.deepEqual((await zones(page)).zones, []);
  assert.ok((await els(page)).every((e) => e.shown));

  // the filter hides the floors: + Heights divides the rest
  await page.click('#tb-filter');
  await page.fill('#f-search', 'floors');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-mode [data-mode="hide"]');
  await page.click('#f-close');
  const floors = (await els(page)).filter((e) => e.match).map((e) => e.key);
  assert.ok(floors.length > 1 && floors.length < all.length);
  const rest = all.map((e) => e.key).filter((k) => !floors.includes(k)).sort();
  await addHeights(page, 100, 105);
  assert.match(await note(page), new RegExp(`^Added Zone 2\\. It divides the ${rest.length} elements shown\\. Undo$`));   // names go on after an Undo
  assert.deepEqual([...(await zones(page)).zones[0].only].sort(), rest);
  // the filter's rest drawn as Ghosts: the floors only
  await page.click('#tb-filter');
  await page.click('#f-mode [data-mode="ghost"]');
  await page.click('#f-close');
  await addHeights(page, 106, 110);
  assert.deepEqual([...(await zones(page)).zones[1].only].sort(), [...floors].sort());
  // hidden again: the rest, the Elements cut into Parts by Zone 1 counted as shown
  await page.click('#tb-filter');
  await page.click('#f-mode [data-mode="hide"]');
  await page.click('#f-close');
  assert.ok((await zoneOf(page)).some((z) => z.cut && rest.includes(z.key)), 'some of the rest cut');
  await addHeights(page, 110, 111);
  assert.deepEqual([...(await zones(page)).zones[2].only].sort(), rest);
  // nothing left out: every element it crosses
  await page.click('#tb-filter');
  await page.click('#f-clear');
  await page.click('#f-close');
  await addHeights(page, 111, 112);
  assert.match(await note(page), /^Added Zone 5\. It divides every element it crosses\. Undo$/);
  assert.equal((await zones(page)).zones[3].only, null);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('a sketch divides the selected elements straight through, square to the face, drawn where the scene is exploded; the bar out of the way; Esc drops it', async () => {
  const { page, errors } = await open();
  const all = await els(page);
  const ids = [100221, 100148];   // a slab of the top floor and the one under it
  await page.click('#tb-filter');
  await page.fill('#f-search', 'floors');
  await page.locator('#f-search').press('Enter');
  for (const [i, id] of ids.entries()) {
    await page.click(`#f-list button[data-i="${all.findIndex((e) => e.id === id)}"]`, i ? { modifiers: ['Control'] } : {});
  }
  await page.fill('#f-search', '');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');
  assert.deepEqual((await state(page)).selection, ids);
  await page.keyboard.press('h');
  await page.keyboard.press('i');
  // exploded by level: the upper slab is drawn higher than it is built
  await page.click('#tb-explode');
  await page.click('#explode-mode [data-mode="vertical"]');
  await page.fill('#explode-amount', '100');
  await page.click('#tb-explode');
  const [upper, lower] = ids.map((id) => all.find((e) => e.id === id));
  const drawn = (await els(page)).filter((e) => ids.includes(e.id));
  assert.ok(drawn.find((e) => e.id === upper.id).box[0][1] > upper.box[0][1] + 1, 'exploded');
  await frame(page, drawn.filter((e) => e.id === upper.id));

  // the clicked point's dot is out of the way while sketching, back when the sketch is dropped
  // (the dot of the element picked last, the lower slab: out of this view, so its hidden flag)
  const dotOff = () => page.$eval('#pick-dot', (d) => d.hidden);
  await page.click('#tb-zones');
  assert.equal(await dotOff(), false);
  await page.click('#z-sketch');
  assert.equal(await dotOff(), true, 'hidden while sketching');
  await page.keyboard.press('Escape');
  assert.equal(await sketch(page), null);
  assert.equal(await dotOff(), false, 'back');

  const k = await sketchOn(page, upper.id);
  assert.equal(k.element, upper.key);
  about(k.plane.origin[1], upper.box[1][1], 1e-4, 'the plane is where the slab is built');
  await draw(page, [0, -7]);
  await draw(page, [0, 7]);
  await page.keyboard.press('Enter');
  for (const a of (await sketch(page)).pieces) about(a, 50, 0.5, 'half');
  await page.click('#z-form [data-za="finish"]');
  assert.match(await note(page), /They divide the 2 selected elements\./);
  const ps = await parts(page);
  for (const e of [upper, lower]) {
    const mine = ps.filter((p) => p.of === e.key).sort((a, b) => a.box[0][0] - b.box[0][0]);
    assert.equal(mine.length, 2, `${e.id} cut in two`);
    about(mine[0].volume + mine[1].volume, 30, 1e-6, 'the parts add up');
    // straight down through both: cut at the same x, the x of the click
    about(mine[0].box[1][0], k.plane.origin[0], 1e-4, 'cut at the line');
    about(mine[1].box[0][0], k.plane.origin[0], 1e-4, 'cut at the line');
  }
  // shown as its Parts, the upper slab stays exploded (they hang under it), and Fit model takes them in
  const after = (await els(page)).find((e) => e.id === upper.id);
  assert.deepEqual(after.box, drawn.find((e) => e.id === upper.id).box, 'still exploded');
  await page.click('#fit');
  const target = (await page.evaluate(() => window.viewer.camera())).target;
  const middle = (Math.min(...drawn.map((e) => e.box[0][1])) + Math.max(...drawn.map((e) => e.box[1][1]))) / 2;
  about(target[1], middle, 0.5, 'fitted to the exploded slabs\' Parts');
  await frame(page, [after]);

  // Esc drops the line being drawn, then the sketch
  await sketchOn(page, upper.id);
  await draw(page, [-1, -4]);
  await draw(page, [1, -4]);
  assert.equal((await sketch(page)).at.length, 2);
  await page.keyboard.press('Escape');
  assert.equal((await sketch(page)).at.length, 0);
  await page.keyboard.press('Escape');
  assert.equal(await sketch(page), null);
  assert.equal(await page.isVisible('#z-form'), false);
  assert.equal((await zones(page)).zones.length, 2, 'nothing added');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('a sketch drawn where the scene is exploded from the centre: the line lands where it is drawn, the Zones where the slab is built', async () => {
  const { page, errors } = await open();
  // the filter isolates the floors; exploded from their centre, the top slab moves up and aside
  await page.click('#tb-filter');
  await page.fill('#f-search', 'floors');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');
  const slab = (await els(page)).find((e) => e.id === 100221);
  await page.click('#tb-explode');
  await page.click('#explode-mode [data-mode="centre"]');
  await page.fill('#explode-amount', '100');
  await page.click('#tb-explode');
  const drawn = (await els(page)).find((e) => e.id === 100221);
  const moved = drawn.box[0].map((x, i) => x - slab.box[0][i]);
  assert.ok(moved[1] > 1 && Math.abs(moved[2]) > 1, `exploded up and aside: ${moved}`);
  await frame(page, [drawn]);
  const k = await sketchOn(page, 100221);
  about(k.plane.origin[1], slab.box[1][1], 1e-4, 'the plane where the slab is built');
  about(k.plane.origin[2], (slab.box[0][2] + slab.box[1][2]) / 2, 0.2, 'clicked in the middle, as built');
  // a line along x through the middle: halves, wherever the slab is drawn
  await draw(page, [-7, 0]);
  await draw(page, [7, 0]);
  await page.keyboard.press('Enter');
  for (const a of (await sketch(page)).pieces) about(a, 50, 1, 'half');
  await page.click('#z-form [data-za="finish"]');
  assert.match(await note(page), /They divide the 36 elements shown\./);
  const mine = (await parts(page)).filter((p) => p.of === slab.key);
  assert.equal(mine.length, 2);
  for (const p of mine) about(p.volume, 15, 0.3, 'a half of the slab');
  assert.deepEqual((await els(page)).find((e) => e.id === 100221).box, drawn.box, 'still exploded');
  assert.deepEqual(errors(), []);
  await page.close();
});

/** The pointer moved to the point [x, y] of the sketch's plane (Shift held when asked): the sketch. */
async function aim(page, q, shift = false) {
  const [x, y] = await page.evaluate((p) => window.viewer.sketchAt(p), q);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.move(x - 3, y - 2);
  await page.mouse.move(x, y);
  if (shift) await page.keyboard.up('Shift');
  await page.waitForTimeout(60);   // the hover is taken on the next frame
  return sketch(page);
}
const nearPt = (a, b, tol, msg = '') => assert.ok(a.every((x, i) => Math.abs(x - b[i]) <= tol), `${msg} ${a} is not ${b}`);

test('+ Sketch drawing aids: the face\'s grid by the zoom; a line along or square to the face, the line before or an edge, Shift keeping it so; a length typed; Snap to the grid', async () => {
  const { page, errors } = await open();
  await page.click('#tb-filter');
  await page.fill('#f-search', '100221');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');
  const slab = (await els(page)).find((e) => e.id === 100221);
  await frame(page, [slab]);
  await sketchOn(page, 100221);
  const stepIs = (x) => page.waitForFunction((v) => window.viewer.sketch()?.step === v, x);   // drawn on the next frame
  await stepIs(1);
  let k = await sketch(page);
  // the face's axes along its edges, from its corner; a grid of 1 m, none on the edge
  assert.equal(k.axes.angle, 0);
  nearPt(k.axes.origin, [-5, -5], 1e-4, 'the corner');
  assert.equal(k.step, 1);
  assert.equal(k.grid, 18);
  assert.equal(await page.textContent('#z-sk-step'), 'grid 1 m');
  // closer: 10 cm
  const c = slab.box[0].map((x, i) => (x + slab.box[1][i]) / 2);
  await page.evaluate(([a, b]) => window.viewer.fitBox(a, b), [c.map((x) => x - 0.6), c.map((x) => x + 0.6)]);
  await stepIs(0.1);
  assert.ok((await sketch(page)).grid > 18);
  await frame(page, [slab]);
  await stepIs(1);

  // from a point: along the face's x within 3°, square to it, free at 18°, Shift keeping it along
  await draw(page, [-3, -2]);
  k = await aim(page, [2, -1.9]);
  assert.deepEqual([k.aim.mark, k.aim.kind], ['∥', 'axis']);
  nearPt(k.aim.q, [2, -2], 1e-4);
  assert.equal(k.tip, '0.0°  ∥ face');
  k = await aim(page, [-2.95, 3]);
  assert.deepEqual([k.aim.mark, k.aim.kind], ['⊥', 'axis']);
  nearPt(k.aim.q, [-3, 3], 1e-4);
  assert.equal(k.tip, '90.0°  ⊥ face');
  k = await aim(page, [0, -1]);
  assert.equal(k.aim.mark, null);
  assert.equal(k.tip, '18.4°');
  k = await aim(page, [0, -1.05], true);
  assert.equal(k.aim.mark, '∥');
  nearPt(k.aim.q, [0, -2], 1e-4);

  // a length typed goes into the card's field and the label; Enter puts the next point at it, the way pointed
  k = await aim(page, [2, -1.9]);
  await page.keyboard.type('2,5');
  assert.equal(await page.inputValue('#z-sk-len'), '2,5');
  assert.equal((await sketch(page)).tip, '0.0°  ∥ face\n2,5 m ↵');
  await page.keyboard.press('Enter');
  k = await sketch(page);
  assert.equal(k.at.length, 2);
  nearPt(k.at[1], [-0.5, -2], 1e-4, '2.5 m along');
  assert.equal(await page.inputValue('#z-sk-len'), '');
  // square to the line before, to where that meets the far edge; a click there, Enter ends the line
  k = await aim(page, [-0.45, 4.9]);
  assert.deepEqual([k.aim.mark, k.aim.kind, k.aim.snapped], ['⊥', 'line', true]);
  nearPt(k.aim.q, [-0.5, 5], 1e-4, 'on the edge');
  await draw(page, [-0.45, 4.9]);
  await page.keyboard.press('Enter');
  k = await sketch(page);
  assert.equal(k.lines.length, 1);
  nearPt(k.lines[0].points[2], [-0.5, 5], 1e-4);
  // a length typed then a click: the point at that length, the way clicked
  await draw(page, [3, -5]);
  await page.keyboard.type('4');
  await draw(page, [3.1, 0]);
  k = await sketch(page);
  nearPt(k.at[1], [3, -1], 1e-4, '4 m square to the edge it starts on');
  await page.keyboard.press('Escape');
  // a length typed that is no number: a note, nothing placed
  await draw(page, [3, -5]);
  await page.keyboard.type('2..');
  await page.keyboard.press('Enter');
  assert.match(await note(page), /Type the length in metres/);
  assert.equal((await sketch(page)).at.length, 1);
  await page.locator('#z-sk-len').press('Escape');
  assert.equal(await page.inputValue('#z-sk-len'), '');
  await page.keyboard.press('Escape');

  // Snap to the grid: a free point goes to the grid's nearest point; along a way, its length to whole steps
  await page.check('#z-sk-grid');
  k = await aim(page, [1.23, -3.71]);
  nearPt(k.aim.q, [1, -4], 1e-4, 'on the grid');
  await draw(page, [1.23, -3.71]);
  k = await aim(page, [1.1, 2.3]);
  nearPt(k.aim.q, [1, 2], 1e-4, '6 m up');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('+ Sketch: a rectangle by two corners along the face\'s axes, or its size typed; Finish makes its pieces Zones', async () => {
  const { page, errors } = await open();
  await page.click('#tb-filter');
  await page.fill('#f-search', '100221');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');
  const slab = (await els(page)).find((e) => e.id === 100221);
  await frame(page, [slab]);
  await sketchOn(page, 100221);
  await page.click('#z-form [data-tool="rect"]');
  assert.equal((await sketch(page)).tool, 'rect');
  assert.equal(await page.getAttribute('#z-sk-len', 'placeholder'), '3 × 2');
  await draw(page, [1, 1]);
  let k = await aim(page, [3, 2.5]);
  assert.equal(k.tip, '2.000 × 1.500 m');
  await draw(page, [3, 2.5]);
  k = await sketch(page);
  assert.equal(k.lines.length, 1);
  assert.equal(k.lines[0].closed, true);
  assert.equal(k.lines[0].points.length, 4);
  for (const [got, want] of k.pieces.map((a, i) => [a, [3, 97][i]])) about(got, want, 1e-3, 'piece');
  // its size typed, toward the pointer: 2 × 1.5 up and left of the corner
  await draw(page, [-2, 1]);
  await aim(page, [-3, 3]);
  await page.keyboard.type('2 x 1,5');
  await page.keyboard.press('Enter');
  k = await sketch(page);
  assert.equal(k.lines.length, 2);
  const xs = k.lines[1].points.map((q) => q[0]), ys = k.lines[1].points.map((q) => q[1]);
  about(Math.min(...xs), -4, 1e-4, 'left');
  about(Math.max(...xs), -2, 1e-4, 'right');
  about(Math.min(...ys), 1, 1e-4, 'bottom');
  about(Math.max(...ys), 2.5, 1e-4, 'top');
  // a double click is no rectangle and ends nothing; Esc drops the corner
  await draw(page, [2, -4]);
  await draw(page, [2, -4], 'dblclick');
  k = await sketch(page);
  assert.equal(k.lines.length, 2);
  assert.equal(k.at.length, 1);
  await page.keyboard.press('Escape');
  assert.equal((await sketch(page)).at.length, 0);
  await page.click('#z-form [data-za="finish"]');
  const zs = (await zones(page)).zones;
  assert.equal(zs.length, 3);
  for (const [got, want] of zs.map((z) => z.area).sort((a, b) => a - b).map((a, i) => [a, [3, 3, 94][i]])) about(got, want, 1e-3, 'zone');

  // started on a line at 45°: its sides run along that line and square to it
  await sketchOn(page, 100221);
  await draw(page, [0, -5]);
  await draw(page, [5, 0]);
  await page.keyboard.press('Enter');
  await page.click('#z-form [data-tool="rect"]');
  await draw(page, [2.5, -2.5]);
  await draw(page, [2.5, 0.5]);
  k = await sketch(page);
  const [a, b] = k.lines[1].points;
  about(Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI) % 90, 45, 1e-3, 'along the line');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('+ Sketch: Pick edge, a line along an edge of the face at the offset typed, kept for the next; from a line drawn, on the side pointed at; off the face none', async () => {
  const { page, errors } = await open();
  await page.click('#tb-filter');
  await page.fill('#f-search', '100221');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');
  const slab = (await els(page)).find((e) => e.id === 100221);
  await frame(page, [slab]);
  await sketchOn(page, 100221);
  await page.click('#z-form [data-tool="edge"]');
  assert.match(await page.textContent('#z-form'), /Offset/);
  // the bottom edge under the pointer, picked whole; nothing typed yet
  let k = await aim(page, [0, -4.95]);
  assert.equal(k.pick.kind, 'edge');
  assert.equal(k.pick.line, null);
  assert.equal(k.tip, 'type the offset');
  await draw(page, [0, -4.95]);
  assert.match(await note(page), /Type the offset first/);
  assert.equal((await sketch(page)).lines.length, 0);
  // 2,5 typed from the model: the line 2.5 m in, Enter adds it, the offset kept for the next
  await page.locator('#z-sk-len').blur();
  await aim(page, [0, -4.95]);
  await page.keyboard.type('2,5');
  k = await sketch(page);
  assert.equal(k.tip, 'offset 2.500 m');
  const ends = (pts) => [pts[0], pts.at(-1)].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  ends(k.pick.line).forEach((q, i) => nearPt(q, [[-5, -2.5], [5, -2.5]][i], 1e-4, 'along the bottom edge'));
  await page.keyboard.press('Enter');
  k = await sketch(page);
  assert.equal(k.lines.length, 1);
  for (const [got, want] of k.pieces.map((a, i) => [a, [25, 75][i]])) about(got, want, 1e-3, 'piece');
  assert.equal(await page.inputValue('#z-sk-len'), '2.5', 'kept, as it was read');
  // a click on the left edge: its line too
  await draw(page, [-4.95, 3]);
  k = await sketch(page);
  assert.equal(k.lines.length, 2);
  ends(k.lines[1].points).forEach((q, i) => nearPt(q, [[-2.5, -5], [-2.5, 5]][i], 1e-4, 'along the left edge'));
  for (const [got, want] of k.pieces.map((a, i) => [a, [6.25, 18.75, 18.75, 56.25][i]])) about(got, want, 1e-3, 'piece');
  // the line drawn at -2.5, 1 m to the side pointed at: above, then below; Esc in the field clears it, one digit typed from the model is the offset
  await page.locator('#z-sk-len').focus();
  await page.locator('#z-sk-len').press('Escape');
  assert.equal(await page.inputValue('#z-sk-len'), '');
  await aim(page, [2, -2.4]);
  await page.keyboard.type('1');
  k = await aim(page, [2, -2.4]);
  assert.equal(k.tip, 'offset 1.000 m');
  assert.equal(k.pick.kind, 'line');
  for (const q of k.pick.line) about(q[1], -1.5, 1e-4, 'above');
  await draw(page, [2, -2.4]);
  await draw(page, [2, -2.6]);
  k = await sketch(page);
  assert.equal(k.lines.length, 4);
  for (const q of k.lines[3].points) about(q[1], -3.5, 1e-4, 'below');
  // so far in it is off the face: a note, nothing added
  await page.fill('#z-sk-len', '20');
  k = await aim(page, [0, -4.95]);
  assert.equal(k.tip, 'offset 20.000 m: off the face');
  await draw(page, [0, -4.95]);
  assert.match(await note(page), /off the face/);
  assert.equal((await sketch(page)).lines.length, 4);
  await page.click('#z-form [data-za="finish"]');
  assert.equal((await zones(page)).zones.length, 8, 'four bands, either side of the line at -2.5');
  assert.deepEqual(errors(), []);
  await page.close();
});

/** A drag on the sketch's plane from the point `a` to `b`, in a few steps. */
async function drag(page, a, b) {
  const [x0, y0] = await page.evaluate((p) => window.viewer.sketchAt(p), a);
  const [x1, y1] = await page.evaluate((p) => window.viewer.sketchAt(p), b);
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x1, y1, { steps: 6 });
  await page.mouse.up();
  return sketch(page);
}

test('+ Sketch: Modify, a line clicked shows its distance to the parallel edge; typed or dragged it moves square to itself; a point dragged; Delete; Ctrl+Z and Ctrl+Y step through the sketch', async () => {
  const { page, errors } = await open();
  await page.click('#tb-filter');
  await page.fill('#f-search', '100221');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');
  const slab = (await els(page)).find((e) => e.id === 100221);
  await frame(page, [slab]);
  await sketchOn(page, 100221);
  await draw(page, [-7, -1]);
  await draw(page, [7, -1]);
  await page.keyboard.press('Enter');
  let k = await sketch(page);
  assert.deepEqual(k.steps, [3, 4], 'the face, two points, the line ended');

  // a click on the line selects it: 4 m from the bottom edge
  await page.click('#z-form [data-tool="modify"]');
  assert.equal(await page.isDisabled('#z-sk-len'), true, 'nothing selected');
  await draw(page, [0, -1]);
  k = await sketch(page);
  assert.deepEqual(k.sel, { line: 0, k: 0 });
  assert.equal(k.dim, '4.000 m');
  assert.equal(await page.getAttribute('#z-sk-len', 'placeholder'), '4.000');
  assert.equal(await page.textContent('#sk-dim'), '4.000 m');
  // 2,5 typed and Enter: 2.5 m from it
  await page.keyboard.type('2,5');
  await page.keyboard.press('Enter');
  k = await sketch(page);
  for (const q of k.lines[0].points) about(q[1], -2.5, 1e-4, 'moved');
  assert.equal(k.dim, '2.500 m');
  for (const [got, want] of k.pieces.map((a, i) => [a, [25, 75][i]])) about(got, want, 1e-3, 'piece');

  // dragged up about 1.1 m with Snap to the grid: 1 m; no shaders compiled on the way (the sketch's materials are kept)
  await page.check('#z-sk-grid');
  await page.evaluate(() => {
    window.__links = 0;
    for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      const link = C.prototype.linkProgram;
      C.prototype.linkProgram = function (...a) { window.__links++; return link.apply(this, a); };
    }
  });
  k = await drag(page, [0, -2.5], [0, -1.4]);
  for (const q of k.lines[0].points) about(q[1], -1.5, 1e-4, 'dragged');
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  assert.equal(await page.evaluate(() => window.__links), 0, 'no shader compiled while dragging');
  // its right end dragged to a grid point
  k = await drag(page, [7, -1.5], [3.1, 1.9]);
  nearPt(k.lines[0].points[1], [3, 2], 1e-4, 'the end where it was dropped');
  nearPt(k.lines[0].points[0], [-7, -1.5], 1e-4, 'the other end where it was');
  // the grid off, 7 px on: under the pointer, not caught by where it just was
  await page.uncheck('#z-sk-grid');
  const [sx, sy] = await page.evaluate((p) => window.viewer.sketchAt(p), [3, 2]);
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + 7, sy);
  await page.mouse.up();
  const end = (await sketch(page)).lines[0].points[1];
  const [ex, ey] = await page.evaluate((p) => window.viewer.sketchAt(p), end);
  assert.ok(Math.hypot(ex - sx - 7, ey - sy) < 0.5, `under the pointer: ${ex - sx}, ${ey - sy}`);
  await page.check('#z-sk-grid');
  // Ctrl+Z steps back, Ctrl+Y on
  await page.keyboard.press('Control+z');
  nearPt((await sketch(page)).lines[0].points[1], [3, 2], 1e-4, 'the 7 px back');
  await page.keyboard.press('Control+z');
  k = await sketch(page);
  nearPt(k.lines[0].points[1], [7, -1.5], 1e-4, 'the end back');
  await page.keyboard.press('Control+z');
  for (const q of (await sketch(page)).lines[0].points) about(q[1], -2.5, 1e-4, 'the drag undone');
  await page.click('#z-form [data-tool="line"]');     // a tool switched: the steps on are kept
  await page.click('#z-form [data-tool="modify"]');
  await page.keyboard.press('Control+y');
  for (const q of (await sketch(page)).lines[0].points) about(q[1], -1.5, 1e-4, 'the drag again');
  assert.deepEqual((await zones(page)).zones, [], 'the Zones untouched');

  // Delete takes the selected line out; Ctrl+Z brings it back; Esc lets go of it first, the sketch stays
  await draw(page, [0, -1.5]);
  assert.deepEqual((await sketch(page)).sel, { line: 0, k: 0 });
  await page.keyboard.press('Delete');
  k = await sketch(page);
  assert.equal(k.lines.length, 0);
  assert.deepEqual(k.pieces.map((a) => Math.round(a)), [100]);
  await page.keyboard.press('Control+z');
  assert.equal((await sketch(page)).lines.length, 1);
  await draw(page, [0, -1.5]);
  await page.keyboard.press('Escape');
  k = await sketch(page);
  assert.ok(k.on && k.sel === null);
  assert.equal(await page.isVisible('#sk-dim'), false);

  // a rectangle's top moved: its sides lengthen with it, 2 m from its bottom
  await page.uncheck('#z-sk-grid');
  await page.click('#z-form [data-tool="rect"]');
  await draw(page, [1, 1]);
  await draw(page, [3, 2]);
  await page.click('#z-form [data-tool="modify"]');
  await draw(page, [2, 2]);
  k = await sketch(page);
  assert.deepEqual(k.sel, { line: 1, k: 2 });
  assert.equal(k.dim, '1.000 m', 'to the rectangle\'s own bottom');
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');
  k = await sketch(page);
  about(Math.abs(ringArea(k.lines[1].points)), 4, 1e-4, 'now 2 × 2');
  await page.click('#z-form [data-za="finish"]');
  assert.equal((await zones(page)).zones.length, 3);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('+ Sketch: labels on the face after Finish, each Zone\'s name and area (or length, or volume) inside its piece, with the slab drawn on where it is exploded; off and on, gone with Show Original, as Ghosts or its Part hidden; renamed; gone with Undo', async () => {
  const { page, errors } = await open();
  // the floors (the filter); exploded from their centre, the top slab moves up and aside
  await page.click('#tb-filter');
  await page.fill('#f-search', 'floors');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');
  const slab = (await els(page)).find((e) => e.id === 100221);   // as built
  await page.click('#tb-explode');
  await page.click('#explode-mode [data-mode="centre"]');
  await page.fill('#explode-amount', '100');
  await page.click('#tb-explode');
  await frame(page, [(await els(page)).find((e) => e.id === 100221)]);
  const k0 = await sketchOn(page, 100221);
  assert.equal(await page.isVisible('#z-labels-row'), false, 'no sketched Zone yet');
  await draw(page, [-7, -1]);
  await draw(page, [7, -1]);
  await page.keyboard.press('Enter');
  const areas = (await sketch(page)).pieces;
  await page.click('#z-form [data-za="finish"]');
  const labels = () => page.evaluate(() => window.viewer.zoneLabels());
  await page.waitForFunction(() => window.viewer.zoneLabels().length === 2 && window.viewer.zoneLabels().every((l) => l.shown));
  let L = await labels();
  assert.equal(await page.isVisible('#z-labels-row'), true);
  // each its Zone's name and area, inside its piece: as built on the slab's top, drawn where the slab is
  const { origin, u, v } = k0.plane;
  const inPlane = (p) => [0, 1].map((j) => [u, v][j].reduce((s, x, i) => s + x * (p[i] - origin[i]), 0));
  const zs = (await zones(page)).zones;
  const drawnSlab = (await els(page)).find((e) => e.id === 100221).box;
  for (const l of L) {
    const z = zs.find((x) => x.id === l.id);
    // the slab 10 m square, the line at -1: a piece 4 m deep below it, 6 m above; the label in its middle
    const [x, y] = inPlane(l.at), below = y < -1, area = below ? 40 : 60;
    assert.ok(areas.some((a) => Math.abs(a - area) < 1e-3), `${l.text}: its piece`);
    assert.equal(l.text, `${z.name}\n${area.toFixed(2)} m²`);
    nearPt([x, y], below ? [0, -3] : [0, 2], 1e-3, 'in the middle of its piece');
    about(l.at[1], slab.box[1][1], 1e-3, 'on the top as built');
    about(l.drawn[1], drawnSlab[1][1], 1e-3, 'drawn on the exploded slab');
    for (const i of [0, 2]) assert.ok(l.drawn[i] > drawnSlab[0][i] && l.drawn[i] < drawnSlab[1][i], 'within the exploded slab');
    const [px, py] = await page.evaluate((p) => window.viewer.project(p), l.drawn);
    assert.ok(Math.hypot(l.screen[0] - px, l.screen[1] - py) < 1.5, `on screen where it is drawn: ${l.screen} / ${px}, ${py}`);
    assert.ok(l.on.length && l.on.every((key) => key.startsWith(`${slab.key}~`)), `only the slab drawn on's Parts: ${l.on}`);
  }
  assert.deepEqual(L.map((l) => Math.sign(inPlane(l.at)[1] + 1)).sort(), [-1, 1], 'one on each side of the line');
  // Length or Volume under the name instead, kept in this browser
  const nameOf = (l) => zs.find((x) => x.id === l.id).name;
  await page.selectOption('#z-labels-what', 'length');
  for (const l of await labels()) assert.equal(l.text, `${nameOf(l)}\nL 10.000 m`, 'a piece of the slab\'s top: its longer side, 10 m');
  await page.selectOption('#z-labels-what', 'volume');
  const pv = await page.evaluate(() => window.viewer.parts());
  for (const l of await labels()) {
    const v = pv.filter((p) => p.zone === l.id).reduce((n, p) => n + p.volume, 0);
    const m = /^Zone \d+\nV ([\d.]+) m³$/.exec(l.text);
    assert.ok(v > 0 && m && Math.abs(Number(m[1]) - v) < 1e-3, `${l.text}: ${v}`);
  }
  assert.equal(await page.evaluate(() => localStorage.getItem('rte-zone-label')), 'volume');
  await page.selectOption('#z-labels-what', 'area');
  assert.deepEqual((await labels()).map((l) => l.text), L.map((l) => l.text));
  // off and on
  await page.uncheck('#z-labels');
  await page.waitForFunction(() => window.viewer.zoneLabels().every((l) => !l.shown));
  await page.check('#z-labels');
  await page.waitForFunction(() => window.viewer.zoneLabels().every((l) => l.shown));
  // Show Original: none; Show Parts: back
  await openZones(page);
  await page.click('#z-show [data-show="original"]');
  await page.waitForFunction(() => window.viewer.zoneLabels().every((l) => !l.shown));
  await openZones(page);
  await page.click('#z-show [data-show="parts"]');
  await page.waitForFunction(() => window.viewer.zoneLabels().every((l) => l.shown));
  // the filter's rest drawn as Ghosts, the slabs among them: no labels on Ghosts
  await page.click('#tb-filter');
  await page.click('#f-mode [data-mode="ghost"]');
  await page.fill('#f-search', 'walls');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');
  await page.waitForFunction(() => window.viewer.zoneLabels().every((l) => !l.shown));
  assert.ok((await page.evaluate(() => window.viewer.parts())).some((p) => p.look === 'ghost'), 'Parts drawn as Ghosts');
  await page.click('#tb-filter');
  await page.fill('#f-search', 'floors');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-mode [data-mode="isolate"]');
  await page.click('#f-close');
  await page.waitForFunction(() => window.viewer.zoneLabels().every((l) => l.shown));
  // the Part under one label hidden by itself: that label goes, though the slabs under it still show their Parts of the Zone
  L = await labels();
  const [cx, cy] = await page.evaluate((p) => window.viewer.project(p), L[0].drawn);
  await page.mouse.click(cx, cy);
  await page.click('#pk-hide');
  assert.equal((await page.evaluate(() => window.viewer.parts())).find((p) => p.key === L[0].on[0]).look, 'hidden', 'the Part at the label hidden');
  await page.waitForFunction((id) => window.viewer.zoneLabels().find((l) => l.id === id).shown === false, L[0].id);
  assert.equal((await labels()).find((l) => l.id === L[1].id).shown, true);
  assert.ok((await page.evaluate(() => window.viewer.parts())).some((p) => p.zone === L[0].id && p.look === 'shown'), 'other Parts of its Zone still shown');
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => window.viewer.zoneLabels().every((l) => l.shown));
  // renamed: the label follows; Ctrl+Z back, then the Zones gone with their labels
  await openZones(page);
  const li = page.locator(`#z-list li[data-id="${L[0].id}"] .z-name`);
  await li.fill('North strip');
  await li.press('Enter');
  await page.waitForFunction((id) => window.viewer.zoneLabels().find((l) => l.id === id)?.text.startsWith('North strip\n'), L[0].id);
  await page.keyboard.press('Control+z');
  await page.waitForFunction((id) => !window.viewer.zoneLabels().find((l) => l.id === id)?.text.startsWith('North strip'), L[0].id);
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => window.viewer.zoneLabels().length === 0);
  assert.equal(await page.locator('#marks .zlabel').count(), 0);
  assert.equal(await page.isVisible('#z-labels-row'), false);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('labels for every Zone: + Heights and + Split on top of the largest of what is in them; Length along the line or up (H), Volume as the row; where they would lie over one another, the one higher in the list shows', async () => {
  const { page, errors } = await open();
  await page.click('#tb-zones');
  assert.equal(await page.isVisible('#z-labels-row'), false, 'no Zone yet');
  await addHeights(page, 100, 105);
  // a split along the roofs, every 4 m, under it in the list
  await page.click('#z-split');
  const roofs = (await els(page)).filter((e) => e.category === 'Roofs').sort((a, b) => a.box[0][0] - b.box[0][0]);
  const topOf = (e) => page.evaluate((q) => window.viewer.project(q), [(e.box[0][0] + e.box[1][0]) / 2, e.box[1][1], (e.box[0][2] + e.box[1][2]) / 2]);
  await page.mouse.click(...await topOf(roofs[0]));
  await page.mouse.click(...await topOf(roofs.at(-1)));
  await page.fill('#z-every', '4');
  await page.click('#z-form [type="submit"]');
  const zs = (await zones(page)).zones;
  assert.ok(zs.length >= 4 && zs[0].kind === 'heights' && zs.slice(1).every((z) => z.kind === 'segment'), `${zs.length} zones`);
  const ps = await parts(page), whole = await zoneOf(page), all = await els(page);
  const inZone = (id) => [...ps.filter((p) => p.zone === id).map((p) => ({ key: p.key, box: p.box })),
    ...whole.filter((w) => w.zone === id).map((w) => ({ key: w.key, box: all.find((e) => e.key === w.key).box }))];
  await page.waitForFunction((n) => window.viewer.zoneLabels().length === n, zs.length);
  assert.equal(await page.isVisible('#z-labels-row'), true);
  const labels = () => page.evaluate(() => window.viewer.zoneLabels());
  let L = await labels();
  // on top of the largest in plan of what is in it, in its middle
  const plan = (b) => (b[1][0] - b[0][0]) * (b[1][2] - b[0][2]);
  for (const l of L) {
    const list = inZone(l.id).sort((a, b) => plan(b.box) - plan(a.box));
    assert.equal(l.on.length, list.length, `${l.id}: may go with any of what is in it`);
    assert.equal(l.on[0], list[0].key, `${l.id}: the largest in plan first`);
    const b = list[0].box;
    nearPt(l.at, [(b[0][0] + b[1][0]) / 2, b[1][1], (b[0][2] + b[1][2]) / 2], 1e-6, `${l.id}: on its top, in the middle`);
    assert.match(l.text, new RegExp(`^${zs.find((z) => z.id === l.id).name}\\n`));
  }
  // Length: up between the heights (H), along the line between two cuts (all of it filled: 4 m)
  await page.selectOption('#z-labels-what', 'length');
  L = await labels();
  assert.equal(L[0].text, 'Zone 1\nH 5.000 m');
  const closed = zs.filter((z) => z.kind === 'segment' && z.from != null && z.to != null);
  assert.ok(closed.length >= 2);
  for (const z of closed) assert.equal(L.find((l) => l.id === z.id).text, `${z.name}\nL 4.000 m`);
  // an open end: as far as what is in it reaches past the cut
  const first = zs.find((z) => z.kind === 'segment' && z.from == null), firstText = L.find((l) => l.id === first.id).text;
  const reach = Number(/\nL ([\d.]+) m$/.exec(firstText)?.[1]);
  assert.ok(reach > 0 && reach < 40, firstText);
  // Volume: what is in it added up, as its row says
  await page.selectOption('#z-labels-what', 'volume');
  for (const l of await labels()) {
    const v = /\nV ([\d.,]+ m³)$/.exec(l.text)?.[1];
    assert.ok(v, l.text);
    assert.ok((await page.textContent(`#z-list li[data-id="${l.id}"] .z-tot`)).includes(`Volume ${v}`), `${l.id}: ${l.text}`);
  }
  // Area: their Area values added up (the synthetic model has none: –)
  await page.selectOption('#z-labels-what', 'area');
  for (const l of await labels()) assert.match(l.text, /\n(A –|[\d.,]+ m²)$/);
  // the labels shown never lie over one another; far out, they would all: only Zone 1's shows
  const boxes = () => page.$$eval('#marks .zlabel:not([hidden])', (l) => l.map((x) => { const r = x.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }));
  const apart = (bs) => bs.every((a, i) => bs.every((b, j) => j <= i || a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1]));
  await page.waitForFunction(() => window.viewer.zoneLabels().filter((l) => l.shown).length >= 2);
  assert.ok(apart(await boxes()), 'fitted: none over another');
  const box = await page.locator('#viewport canvas').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 300);   // small, still in view
  await page.waitForFunction(() => { const l = window.viewer.zoneLabels(); return l[0].shown && l.slice(1).every((x) => !x.shown && x.covered); });
  assert.ok(apart(await boxes()));
  await page.click('#fit');
  await page.waitForFunction(() => window.viewer.zoneLabels().filter((l) => l.shown).length >= 2);
  // off with the switch; gone with the Zones (Undo twice)
  await page.uncheck('#z-labels');
  await page.waitForFunction(() => window.viewer.zoneLabels().every((l) => !l.shown));
  await page.check('#z-labels');
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => window.viewer.zoneLabels().length === 1);
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => window.viewer.zoneLabels().length === 0);
  assert.equal(await page.isVisible('#z-labels-row'), false);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('+ Sketch, Edit sketch after Finish: its lines on the face again, one moved; Finish keeps each Zone whose piece stays mostly the same, its name and hidden Part; Esc leaves it; Ctrl+Z', async () => {
  const { page, errors } = await open();
  await page.click('#tb-filter');
  await page.fill('#f-search', '100221');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');
  await frame(page, [(await els(page)).find((e) => e.id === 100221)]);
  await sketchOn(page, 100221);
  await draw(page, [-7, -1]);
  await draw(page, [7, -1]);
  await page.keyboard.press('Enter');
  const drawn = (await sketch(page)).lines;
  await page.click('#z-form [data-za="finish"]');
  await page.waitForFunction(() => window.viewer.zoneLabels().length === 2);
  let zs = (await zones(page)).zones;
  assert.deepEqual(zs.map((z) => [z.id, z.name, Math.round(z.area)]), [['z1', 'Zone 1', 40], ['z2', 'Zone 2', 60]]);
  assert.deepEqual(zs[0].lines, drawn, 'its lines kept with it');
  assert.ok(zs.every((z) => z.on === zs[0].on && z.on.endsWith('1877d')), 'and the slab drawn on');
  // renamed; the north piece's Part hidden by itself
  const name = page.locator('#z-list li[data-id="z1"] .z-name');
  await name.fill('South');
  await name.press('Enter');
  await page.waitForFunction(() => window.viewer.zones().zones[0].name === 'South');
  const north = (await page.evaluate(() => window.viewer.zoneLabels())).find((l) => l.id === 'z2');
  const [nx, ny] = await page.evaluate((p) => window.viewer.project(p), north.drawn);
  await page.mouse.click(nx, ny);
  await page.click('#pk-hide');
  const hiddenKey = north.on[0];
  const lookOf = async (key) => (await page.evaluate(() => window.viewer.parts())).find((p) => p.key === key)?.look;
  assert.equal(await lookOf(hiddenKey), 'hidden');

  // Edit sketch: the line on the face again, Modify on; Esc leaves it as it was
  await page.click('#z-list li[data-id="z2"] [data-za="edit"]');
  let k = await sketch(page);
  assert.equal(k.edit, 'Sketch 1');
  assert.equal(k.tool, 'modify');
  assert.deepEqual(k.lines, drawn);
  assert.deepEqual(k.pieces.map((a) => Math.round(a)), [40, 60]);
  assert.match(await page.textContent('#z-form'), /Editing Sketch 1/);
  await page.keyboard.press('Escape');
  assert.equal(await sketch(page), null);
  assert.deepEqual((await zones(page)).zones.map((z) => Math.round(z.area)), [40, 60]);
  // again: the line 3 m from the south edge (it was 4), Finish: both kept, their names, the hidden Part
  await page.click('#z-list li[data-id="z1"] [data-za="edit"]');
  await draw(page, [0, -1]);
  assert.equal((await sketch(page)).dim, '4.000 m');
  await page.keyboard.type('3');
  await page.keyboard.press('Enter');
  assert.deepEqual((await sketch(page)).pieces.map((a) => Math.round(a)), [30, 70]);
  await page.click('#z-form [data-za="finish"]');
  await page.waitForFunction(() => Math.round(window.viewer.zones().zones[0].area) === 30);
  assert.match(await note(page), /^Edited Sketch 1: South, Zone 2 kept\. Undo$/);
  zs = (await zones(page)).zones;
  assert.deepEqual(zs.map((z) => [z.id, z.name, Math.round(z.area)]), [['z1', 'South', 30], ['z2', 'Zone 2', 70]]);
  for (const q of zs[0].lines[0].points) about(q[1], -2, 1e-4, 'the line kept where it was moved');
  await page.waitForFunction((key) => window.viewer.parts().some((p) => p.key === key), hiddenKey);
  assert.equal(await lookOf(hiddenKey), 'hidden', 'the hidden Part still hidden');
  assert.equal((await page.evaluate(() => window.viewer.parts())).find((p) => p.zone === 'z1').look, 'shown');
  assert.deepEqual((await page.evaluate(() => window.viewer.zoneLabels())).map((l) => l.text.split('\n')[1]), ['30.00 m²', '70.00 m²']);
  // Ctrl+Z: as before the edit
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => Math.round(window.viewer.zones().zones[0].area) === 40);
  assert.deepEqual((await zones(page)).zones.map((z) => [z.id, z.name]), [['z1', 'South'], ['z2', 'Zone 2']]);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('the Zones card: the + buttons and their form above the list; drawing a sketch, only its commands, Finish first; editing one, its own zones besides; all back after', async () => {
  const { page, errors } = await open();
  await page.click('#tb-filter');
  await page.fill('#f-search', '100221');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');
  await page.click('#tb-zones');
  await frame(page, [(await els(page)).find((e) => e.id === 100221)]);
  const y = async (sel) => (await page.locator(sel).first().boundingBox())?.y ?? null;
  const shownRows = () => page.$$eval('#z-list li', (l) => l.filter((li) => li.offsetParent).map((li) => li.dataset.id));
  const rest = ['#z-box', '#z-show', '#z-labels-row', '#z-totals-row'];
  // + Sketch: none of the list, nor the other commands; Finish above the tools
  await sketchOn(page, 100221);
  for (const sel of [...rest, '#z-list']) assert.equal(await page.isVisible(sel), false, `${sel} hidden while sketching`);
  assert.ok(await y('#z-form [data-za="finish"]') < await y('#z-form [data-tool="line"]'), 'Finish above the tools');
  await draw(page, [-7, -1]);
  await draw(page, [7, -1]);
  await page.keyboard.press('Enter');
  await page.click('#z-form [data-za="finish"]');
  await page.waitForFunction(() => window.viewer.zones().zones.length === 2);
  // back: the + buttons first, then the switches, then the list
  for (const sel of rest) assert.equal(await page.isVisible(sel), true, `${sel} back`);
  assert.deepEqual(await shownRows(), ['z1', 'z2']);
  assert.ok(await y('#z-box') < await y('#z-show') && await y('#z-show') < await y('#z-list'));
  // + Heights: its form under the + buttons, above the list; the list kept
  await page.click('#z-heights');
  assert.ok(await y('#z-form') < await y('#z-list'), 'the form above the list');
  assert.equal(await page.isVisible('#z-list'), true);
  await page.fill('#z-from', '98.5');
  await page.fill('#z-to', '99');
  await page.click('#z-form [type="submit"]');
  await page.waitForFunction(() => window.viewer.zones().zones.length === 3);
  assert.deepEqual(await shownRows(), ['z1', 'z2', 'z3']);
  // Edit sketch, scrolled down to it: only Sketch 1's zones, their names and Values; Finish at the top
  await page.$eval('#zones .f-body', (b) => { b.scrollTop = b.scrollHeight; });
  await page.click('#z-list li[data-id="z2"] [data-za="edit"]');
  assert.equal((await sketch(page)).edit, 'Sketch 1');
  assert.deepEqual(await shownRows(), ['z1', 'z2'], 'only the sketch\'s zones');
  for (const sel of rest) assert.equal(await page.isVisible(sel), false, `${sel} hidden while editing`);
  assert.equal(await page.$eval('#zones .f-body', (b) => b.scrollTop), 0, 'from the top');
  for (const a of ['up', 'down', 'remove', 'show', 'edit']) assert.equal(await page.isVisible(`#z-list li[data-id="z1"] [data-za="${a}"]`), false, `no ${a} while drawing`);
  assert.equal(await page.isVisible('#z-list li[data-id="z1"] .z-name'), true);
  assert.equal(await page.isVisible('#z-list li[data-id="z1"] [data-za="values"]'), true);
  const zb = await page.locator('#zones').boundingBox(), fb = await page.locator('#z-form [data-za="finish"]').boundingBox();
  assert.ok(fb.y > zb.y && fb.y + fb.height < zb.y + zb.height, 'Finish in view');
  assert.ok(fb.y < await y('#z-form [data-tool="line"]') && fb.y < await y('#z-list'), 'above the tools and the zones');
  // renamed while editing; Esc: all back
  const name = page.locator('#z-list li[data-id="z1"] .z-name');
  await name.fill('South');
  await name.press('Enter');
  await page.waitForFunction(() => window.viewer.zones().zones[0].name === 'South');
  assert.equal((await sketch(page))?.edit, 'Sketch 1', 'still editing');
  await page.keyboard.press('Escape');
  assert.equal(await sketch(page), null);
  assert.deepEqual(await shownRows(), ['z1', 'z2', 'z3']);
  for (const sel of rest) assert.equal(await page.isVisible(sel), true, `${sel} back`);
  assert.equal(await page.isVisible('#z-list li[data-id="z3"] [data-za="remove"]'), true);
  // again, Finish: all back
  await page.click('#z-list li[data-id="z1"] [data-za="edit"]');
  assert.deepEqual(await shownRows(), ['z1', 'z2']);
  await page.click('#z-form [data-za="finish"]');
  await page.waitForFunction(() => window.viewer.sketch() === null);
  assert.deepEqual(await shownRows(), ['z1', 'z2', 'z3']);
  assert.equal(await page.isVisible('#z-box'), true);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Settings > Units in millimetres: + Heights, a sketch\'s length typed and the Zones list read and write lengths in them', async () => {
  const { page, errors } = await open();
  const unit = (k) => `#set-units select[data-kind="${k}"][data-what="unit"]`;
  await page.click('#settings-toggle');
  await page.selectOption(unit('length'), 'mm');
  await page.selectOption(unit('area'), 'cm²');
  await page.click('#settings-toggle');
  // + Heights: the band in mm; a height typed with its own unit is read in it
  await page.click('#tb-zones');
  await page.click('#z-heights');
  assert.equal(await page.inputValue('#z-from'), '98500');
  assert.equal(await page.inputValue('#z-to'), '116000');
  await page.fill('#z-from', '100000');
  await page.fill('#z-to', '105 m');
  await page.click('#z-form [type="submit"]');
  const what = () => page.$$eval('#z-list .z-what > span:first-child', (l) => l.map((x) => x.textContent));
  assert.deepEqual(await what(), ['Heights 100000 to 105000 mm']);
  const inMm = (await zones(page)).zones[0];
  // the same band typed in metres is the same Zone
  await page.click('#settings-toggle');
  await page.click('#set-reset');
  await page.click('#settings-toggle');
  assert.deepEqual(await what(), ['Heights 100.000 to 105.000 m'], 'the list in metres again');
  await page.click('#z-heights');
  await page.fill('#z-from', '100');
  await page.fill('#z-to', '105');
  await page.click('#z-form [type="submit"]');
  const inM = (await zones(page)).zones[1];
  assert.ok(Math.abs(inM.from - inMm.from) < 1e-9 && Math.abs(inM.to - inMm.to) < 1e-9, `${JSON.stringify([inM.from, inM.to])} vs ${JSON.stringify([inMm.from, inMm.to])}`);
  for (let i = 0; i < 2; i++) await page.evaluate(() => document.querySelector('#z-list [data-za="remove"]').click());

  // a sketch: the length typed in mm, the label by the pointer and the grid in mm
  await page.click('#settings-toggle');
  await page.selectOption(unit('length'), 'mm');
  await page.click('#settings-toggle');
  await page.click('#tb-filter');
  await page.fill('#f-search', '100221');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');
  const slab = (await els(page)).find((e) => e.id === 100221);
  await frame(page, [slab]);
  await sketchOn(page, 100221);
  await page.waitForFunction(() => window.viewer.sketch()?.step === 1);
  assert.equal(await page.textContent('#z-sk-step'), 'grid 1000 mm');
  assert.equal(await page.getAttribute('#z-sk-len', 'placeholder'), 'mm');
  await draw(page, [-3, -2]);
  await aim(page, [2, -1.9]);
  await page.keyboard.type('2500');
  assert.equal((await sketch(page)).tip, '0.0°  ∥ face\n2500 mm ↵');
  await page.keyboard.press('Enter');
  nearPt((await sketch(page)).at[1], [-0.5, -2], 1e-4, '2500 mm along');
  await page.keyboard.type('2..');
  await page.keyboard.press('Enter');
  assert.match(await note(page), /Type the length in millimetres, as 2500\./);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('each Zone\'s totals in its row: Volume, Area, Surface and Mass at first, in the units of Settings; Totals picks them; Quantities by zone gives the same', async () => {
  const { page, errors } = await open();
  await addHeights(page, 100, 105);
  const row = () => page.textContent('#z-list li .z-tot');
  const num = (t, re) => Number(t.match(re)[1].replace(/,/g, ''));
  const t0 = await row();
  assert.match(t0, /^Volume [\d,.]+ m³ · Area [\d,.]+ m²(?: \(\d+ without\))? · Surface [\d,.]+ m² · Mass [\d,]+ kg( \(\d+ without\))?$/);
  const picks = () => page.$$eval('#z-totals-pick input', (l) => l.map((x) => [x.value, x.checked]));
  const names = await picks();
  assert.deepEqual(names.slice(0, 1), [['Volume', true]], 'the exporter\'s volume first');
  assert.ok(names.some(([n, on]) => n === 'Area' && on));
  assert.equal(await page.textContent('#z-totals-what'), 'Volume, Area, Surface, Mass');

  // Quantities by zone: grouped by Zone, a column for each total, the same numbers
  await page.click('#z-qto');
  let q = await qto(page);
  assert.equal(q.open, true);
  assert.deepEqual(q.spec.groupBy, ['Zone']);
  assert.deepEqual(q.spec.columns.map((c) => c.name), ['Count', 'Volume (m³)', 'Area (m²)', 'Surface (m²)', 'Mass (kg)']);   // Count first, as always
  const z1 = q.rows.find((r) => r.cells[0] === 'Zone 1');
  const vol = z1.cells[q.head.indexOf('Volume (m³)')], area = z1.cells[q.head.indexOf('Area (m²)')];
  assert.ok(Math.abs(num(t0, /^Volume ([\d,.]+) m³/) - vol) <= 0.0005 + 1e-9, `${t0} vs ${vol} m³`);
  assert.ok(Math.abs(num(t0, /Area ([\d,.]+) m²/) - area) <= 0.005 + 1e-9, `${t0} vs ${area} m²`);
  const cell = (head) => z1.cells[q.head.indexOf(head)];
  assert.ok(Math.abs(num(t0, /Surface ([\d,.]+) m²/) - cell('Surface (m²)')) <= 0.005 + 1e-9);
  assert.ok(Math.abs(num(t0, /Mass ([\d,.]+) kg/) - cell('Mass (kg)')) <= 0.5 + 1e-9);

  // in dm³ and cm²: the row, and the table's columns
  await page.click('#settings-toggle');
  await page.selectOption('#set-units select[data-kind="volume"][data-what="unit"]', 'dm³');
  await page.selectOption('#set-units select[data-kind="area"][data-what="unit"]', 'cm²');
  await page.click('#settings-toggle');
  const t1 = await row();
  assert.ok(Math.abs(num(t1, /^Volume ([\d,]+) dm³/) - vol * 1000) <= 0.5 + 1e-6, `${t1} vs ${vol} m³`);
  assert.ok(Math.abs(num(t1, /Area ([\d,]+) cm²/) - area * 10000) <= 0.5 + 1e-6, `${t1} vs ${area} m²`);
  q = await qto(page);
  assert.ok(q.head.includes('Volume (dm³)') && q.head.includes('Area (cm²)'), q.head.join(', '));

  // Totals: Volume unticked leaves the Area; kept for the next page in this browser
  await page.click('#z-totals summary');
  for (const n of ['Volume', 'Surface', 'Mass']) await page.uncheck(`#z-totals-pick input[value="${n}"]`);
  assert.match(await row(), /^Area [\d,]+ cm²(?: \(\d+ without\))?$/);
  assert.equal(await page.textContent('#z-totals-what'), 'Area');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('rte-zone-totals-2'))), ['Area']);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('+ Sketch: the grid at a spacing typed, X and Y apart, Snap to the grid on; points and lengths snap to it; too fine to draw; empty: by the zoom again', async () => {
  const { page, errors } = await open();
  await page.click('#tb-filter');
  await page.fill('#f-search', '100221');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');
  const slab = (await els(page)).find((e) => e.id === 100221);
  await frame(page, [slab]);
  await sketchOn(page, 100221);
  await page.waitForFunction(() => window.viewer.sketch()?.step === 1);
  assert.equal(await page.getAttribute('#z-sk-gx', 'placeholder'), 'auto');
  assert.ok(!(await page.isChecked('#z-sk-grid')));
  // X 2.5, Y 2 (Enter in the second field): the grid's lines across the face's x every 2.5 m, across its y every 2 m
  await page.fill('#z-sk-gx', '2.5');
  await page.fill('#z-sk-gy', '2');
  await page.locator('#z-sk-gy').press('Enter');
  await page.waitForFunction(() => String(window.viewer.sketch()?.step) === '2.5,2');
  assert.ok(await page.isChecked('#z-sk-grid'), 'a spacing typed snaps');
  assert.equal(await page.textContent('#z-sk-step'), 'grid 2.5 × 2 m');
  assert.ok((await sketch(page)).grid > 0);
  // a free point: the nearest grid point from the face's corner (-5, -5)
  let k = await aim(page, [-1.3, 1.2]);
  nearPt(k.aim.q, [-2.5, 1], 1e-4, 'on the 2.5 × 2 grid');
  await draw(page, [-1.3, 1.2]);
  // along x a length of whole X steps, along y of whole Y steps
  k = await aim(page, [1.4, 1.05]);
  assert.equal(k.aim.mark, '∥');
  nearPt(k.aim.q, [2.5, 1], 1e-4, '2 × 2.5 m along x');
  k = await aim(page, [-2.45, 3.1]);
  nearPt(k.aim.q, [-2.5, 3], 1e-4, '1 × 2 m along y');
  await page.keyboard.press('Escape');
  // too fine to draw at this zoom: it snaps, not drawn
  await page.fill('#z-sk-gx', '0.01');
  await page.fill('#z-sk-gy', '');
  await page.locator('#z-sk-gy').press('Enter');
  await page.waitForFunction(() => String(window.viewer.sketch()?.step) === '0.01,0.01');
  assert.equal(await page.textContent('#z-sk-step'), 'grid 0.01 m (too fine to draw here)');
  assert.equal((await sketch(page)).grid, 0);
  // no length: a note, the grid as it was
  await page.fill('#z-sk-gx', 'abc');
  await page.locator('#z-sk-gx').press('Enter');
  assert.match(await note(page), /Type the grid's spacing in metres, as 2\.5/);
  assert.equal(String((await sketch(page)).step), '0.01,0.01');
  // both empty: by the zoom again
  await page.fill('#z-sk-gx', '');
  await page.locator('#z-sk-gx').press('Enter');
  await page.waitForFunction(() => window.viewer.sketch()?.step === 1);
  assert.equal(await page.textContent('#z-sk-step'), 'grid 1 m');
  assert.deepEqual(errors(), []);
  await page.close();
});
