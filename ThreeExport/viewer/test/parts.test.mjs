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
const names = (page) => page.$$eval('#z-list .z-name', (l) => l.map((x) => x.value));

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
  await page.click('#z-show [data-show="original"]');
  assert.deepEqual(await looks(), { cut: ['shown'], parts: ['hidden'] });
  await page.click('#z-show [data-show="both"]');
  assert.deepEqual(await looks(), { cut: ['shown'], parts: ['shown'] });
  assert.equal(await page.getAttribute('#z-show [data-show="both"]', 'aria-pressed'), 'true');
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

test('+ Split: two points on the model, then every 4 m; the segments are Zones', async () => {
  const { page, errors } = await open();
  await page.click('#tb-zones');
  await page.click('#z-split');
  assert.match(await page.textContent('#z-form'), /Click two points on the model/);
  const box = await page.locator('#viewport canvas').boundingBox();
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.62);
  assert.match(await page.textContent('#z-form'), /Now the second point/);
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.62);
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
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.62);
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.62);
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
  await page.fill('#v-name', 'Hidden part');
  await page.click('#v-add [type="submit"]');
  // Show Original and the Part shown again, then the View back
  await page.click('#z-show [data-show="original"]');
  await page.keyboard.press('Control+z');
  assert.equal((await parts(page)).find((x) => x.key === p.key).look, 'hidden', 'Show Original: not in the scene');
  await page.click('#z-show [data-show="parts"]');
  assert.equal((await parts(page)).find((x) => x.key === p.key).look, 'shown', 'Undo showed it again');
  await page.click('#z-show [data-show="original"]');
  await page.click('#v-list [data-a="go"]');
  assert.equal(await page.getAttribute('#z-show [data-show="parts"]', 'aria-pressed'), 'true');
  assert.equal((await parts(page)).find((x) => x.key === p.key).look, 'hidden');
  // a View in Show Original
  await page.click('#z-show [data-show="original"]');
  await page.fill('#v-name', 'Original');
  await page.click('#v-add [type="submit"]');
  assert.deepEqual((await page.evaluate(() => window.viewer.viewStates())).map((s) => s.parts), ['parts', 'original']);
  assert.match(await page.textContent('#v-note'), /Save file/);

  // Save file, open the copy: the same Zones and Parts, the Views still work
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
  await again.page.click('#v-list li:first-child [data-a="go"]');
  assert.equal((await parts(again.page)).find((x) => x.key === p.key).look, 'hidden');
  assert.equal(await again.page.getAttribute('#z-show [data-show="parts"]', 'aria-pressed'), 'true');
  assert.deepEqual(again.errors(), []);
  await again.page.close();
});

// ---------- step 3: Parts in Filter, Colour by and Quantities; own values on Parts and Zones ----------
const qto = (page) => page.evaluate(() => window.viewer.qto());
const openZones = async (page) => { if (!(await page.isVisible('#zones'))) await page.click('#tb-zones'); };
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
  await page.click('#z-show [data-show="original"]');
  const original = await total();
  assert.equal(original.n, (await els(page)).length);
  near(parts0.volume, original.volume, 'the Parts add up to the elements');
  assert.equal(parts0.n, original.n - (await zoneOf(page)).filter((z) => z.cut).length + list.length);
  await page.click('#z-show [data-show="both"]');
  assert.deepEqual(await total(), parts0, 'Show Both: the Parts, not the elements they cut');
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
  assert.ok(z1.every((p) => pour.parts.get(p.key) === '1 m³'), 'the Parts in Zone 1 take its value');
  assert.ok(rest.every((p) => pour.parts.get(p.key) === null));
  for (const z of await zoneOf(page)) assert.equal(pour.els.get(z.key), z.zone === 'z1' ? '1 m³' : null, `${z.key}: wholly in Zone 1, or not`);

  // a cut Element's own value: its rest Part takes it; its Part in Zone 1 keeps the Zone's
  const one = z1[0];
  const id = (await els(page)).find((e) => e.key === one.of).id;
  await openZones(page);
  await page.click('#z-show [data-show="original"]');
  await pick(page, id);
  await typeIn(page, 'Pour', '5');
  await page.click('#z-show [data-show="parts"]');
  pour = await pourOf();
  assert.equal(pour.els.get(one.of), '5 m³');
  assert.equal(pour.parts.get(`${one.of}~`), '5 m³', 'the rest takes its Element\'s');
  assert.equal(pour.parts.get(one.key), '1 m³', 'the Zone\'s wins over the Element\'s');
  // the Part's own wins; without one its field says where its value comes from
  await pick(page, id, '· Zone 1');
  assert.equal(await field(page, 'Pour').getAttribute('placeholder'), '1 m³ · from Zone 1');
  await typeIn(page, 'Pour', '7');
  assert.equal((await pourOf()).parts.get(one.key), '7 m³');
  // Filter and Quantities read them
  await page.click('#f-add');
  await page.fill('#f-rules .rule .r-name', 'Pour');
  await page.fill('#f-rules .rule .r-val', '1');
  await page.locator('#f-search').press('Enter');
  assert.deepEqual((await parts(page)).filter((p) => p.match).map((p) => p.key).sort(), z1.filter((p) => p.key !== one.key).map((p) => p.key).sort());
  await page.click('#f-clear');
  // Ctrl+Z: the Part's value, then the Element's
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  assert.equal((await pourOf()).parts.get(one.key), '1 m³');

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
  assert.equal((await pourOf()).parts.get(z1[1].key), '1 m³');
  await page.click('#own-import [data-oi="close"]');

  // Save file, open the copy: the Zone's, the Element's and the Part's values are there
  const before = await pourOf();
  if (!(await page.isVisible('#views'))) await page.click('#tb-views');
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
