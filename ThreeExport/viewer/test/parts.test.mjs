// Zones and Parts in the page (zones.js, partscene.js; words in CONTEXT.md): Zones made in the
// Zones card cut the Elements they cross into Parts, which are drawn, clicked, inspected and
// hidden like Elements; Show Parts / Original / Both; one Undo history; Views keep the switch
// and hidden Parts; Save file keeps the Zones and the page cuts again when it opens.
// Opens tests/out/synthetic.html (written by the C# tests) in headless Chromium.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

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
