// The Clashes card (src/clashpanel.js) in the page: two files and one file in itself, what is
// shown for a clash, statuses, Undo, a run again, distances and heights, Excel, Views and Save
// file. Opens dist/pb-viewer in headless Chromium, with workers, as a page has them.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { readXlsx } from '../src/ownimport.js';
import { box, roomsGlb } from './rooms-sample.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, '..', '..', 'tests', 'out');
const app = path.join(here, '..', 'dist', 'pb-viewer', 'index.html');
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

// metres, y up. In the structure: a beam's end 20 mm in the wall, the slab only on it, a bar in
// the slab, a wall modelled twice. The services: a pipe through the wall, a duct 30 mm before it.
const STRUCTURE = [
  { id: 1, name: 'Wall', category: 'Walls', solid: box(0, 0, -0.3, 6, 3, 0) },
  { id: 2, name: 'Slab', category: 'Floors', solid: box(-1, 3, -3, 7, 3.2, 1) },
  { id: 3, name: 'Beam', category: 'Structural Framing', solid: box(2, 2, -0.02, 2.3, 2.5, 3) },
  { id: 4, name: 'Bar', category: 'Structural Rebar', solid: box(0, 3.08, -2, 0.02, 3.1, 0.5) },
  { id: 5, name: 'Twin 1', category: 'Walls', solid: box(10, 0, 0, 14, 3, 0.2) },
  { id: 6, name: 'Twin 2', category: 'Walls', solid: box(10, 0, 0, 14, 3, 0.2) },
];
const SERVICES = [
  { id: 11, name: 'Pipe', category: 'Pipes', solid: box(4, 1, -1, 4.1, 1.1, 1) },
  { id: 12, name: 'Duct', category: 'Ducts', solid: box(0.2, 0.5, 0.03, 0.6, 0.9, 2) },
  { id: 13, name: 'Road', category: 'Roads', solid: box(-5, -4, -5, 16, -3.9, 5) },
];
const glb = (elements, name, more = {}) => ({ name: `${name}.glb`, mimeType: 'model/gltf-binary', buffer: Buffer.from(roomsGlb({ elements, name, ...more })) });

let browser;
before(async () => { browser = await chromium.launch({ args }); });
after(async () => { await browser?.close(); });

async function open({ file = app, files = [glb(STRUCTURE, 'Structure'), glb(SERVICES, 'Services')], init = null } = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', acceptDownloads: true });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.setDefaultTimeout(10000);
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
  if (init) await page.addInitScript(init);
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(file).href);
  if (file === app) await page.setInputFiles('#start-input', files);
  await page.waitForFunction((n) => window.viewer.models().length >= n, files.length, { timeout: 30000 });
  await page.waitForSelector('#status', { state: 'hidden' });
  return { page, errors: () => errors.filter((e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e)) };
}
const state = (page) => page.evaluate(() => window.viewer.clashes());
/** Check pressed (or Run again), and its end awaited: what the check shown has, [[A, B, millimetres, status], ...] by name. */
async function check(page, button = '#cl-go') {
  await page.click(button);
  await page.waitForFunction(() => { const c = window.viewer.clashes(); return !c.running && !c.form; });
  return found(page);
}
async function found(page) {
  const c = await state(page), names = await page.evaluate(() => Object.fromEntries(window.viewer.elements().map((e) => [e.key, e.type])));
  return c.checks.find((x) => x.id === c.current).items.map((x) => [names[x.a] ?? x.a, names[x.b] ?? x.b, x.value == null ? null : Math.round(x.value * 1000), x.status]);
}
const looks = (page) => page.evaluate(() => Object.fromEntries(window.viewer.elements().map((e) => [e.type, e.ghost ? 'ghost' : e.shown ? 'shown' : 'hidden'])));
/** The label at the clash looked at, once a frame has put it there. */
const label = async (page) => { await page.waitForFunction(() => window.viewer.clashes().label); return (await state(page)).label; };
const row = (page, text) => page.locator('#cl-list .cl-go', { hasText: text });

test('two files: asked in one click; a clash in the model: two in colour, the rest ghosts, how deep; Escape; accepted, noted, Undo; run again', async () => {
  const { page, errors } = await open();
  await page.click('#tb-clashes');
  // with no check yet, the card opens on the form: the first file against the second, 10 mm
  const { form } = await state(page);
  assert.deepEqual([form.a.file, form.b.file, form.kind, form.limit], ['m1', 'm2', 'overlap', 0.01]);
  assert.equal(await page.getAttribute('#cl-name', 'placeholder'), 'Structure × Services');
  assert.deepEqual(await check(page), [['Wall', 'Pipe', 150, 'new']]);
  assert.match((await state(page)).note, /^\d+ pairs? checked in [\d.]+ s\.$/);
  assert.equal(await page.textContent('#tb-clashes-n'), '1');
  assert.equal((await page.textContent('.cl-gh')).replace(/\s+/g, ' '), 'Walls × Pipes1');

  // in the model
  const before = await page.evaluate(() => window.viewer.camera());
  await row(page, 'Pipe').click();
  assert.deepEqual(await looks(page), { Wall: 'shown', Pipe: 'shown', Slab: 'ghost', Beam: 'ghost', Bar: 'ghost', 'Twin 1': 'ghost', 'Twin 2': 'ghost', Duct: 'ghost', Road: 'ghost' });
  assert.equal(await label(page), '150 mm deep');
  const seen = await state(page);
  assert.ok(seen.lines > 0);
  assert.deepEqual(seen.colours, { Wall: '#eb6834', Pipe: '#7a5cf0' });
  assert.notDeepEqual((await page.evaluate(() => window.viewer.camera())).position, before.position);
  // in the middle of what the card leaves free, and there it stays when the view is turned
  const spot = () => page.evaluate(() => window.viewer.project(window.viewer.clashes().checks[0].items[0].at));
  const card = await page.locator('#clashes').boundingBox(), [x, y] = await spot();
  assert.ok(Math.abs(x - (card.x + card.width + 1280) / 2) < 12 && Math.abs(y - 475) < 60, `at ${x}, ${y}`);
  await page.mouse.move(1000, 700);
  await page.mouse.down();
  await page.mouse.move(1130, 660, { steps: 6 });
  await page.mouse.up();
  const turned = await page.evaluate(() => window.viewer.camera()), [x2, y2] = await spot();
  assert.ok(Math.hypot(x2 - x, y2 - y) < 3, `${[x, y]} is ${[x2, y2]} after a turn`);
  assert.notDeepEqual(turned.position, before.position);
  // the wall, the bigger one, see-through
  assert.deepEqual(await page.evaluate(() => window.viewer.elements().filter((e) => ['Wall', 'Pipe'].includes(e.type)).map((e) => e.drawn[0].alpha)), [0.45, 1]);
  assert.equal(await page.textContent('#vis-text'), 'Clash: the rest as ghosts');
  // one of them selected for its properties: the clash stays; Escape first ends that, then the clash
  await page.click('.cl-el[data-el="b"]');
  assert.equal(await page.evaluate(() => window.viewer.state().selected), 11);
  await page.keyboard.press('Escape');
  assert.equal((await state(page)).looked !== null, true);
  await page.keyboard.press('Escape');
  assert.equal((await state(page)).looked, null);
  assert.ok(!Object.values(await looks(page)).includes('ghost'));

  // accepted: off the list, not off the check
  await row(page, 'Pipe').click();
  await page.selectOption('.cl-more [data-set]', 'accepted');
  await page.fill('.cl-more [data-note]', 'sleeve agreed');
  await page.press('.cl-more [data-note]', 'Enter');
  assert.deepEqual((await state(page)).checks[0].items.map((x) => [x.status, x.note]), [['accepted', 'sleeve agreed']]);
  assert.equal(await page.isHidden('#tb-clashes-n'), true);
  await page.click('#vis-clash');
  assert.equal(await page.locator('#cl-list .cl-go').count(), 0);
  await page.click('[data-st="accepted"]');
  assert.equal(await page.locator('#cl-list .cl-go').count(), 1);
  assert.equal(await page.textContent('.cl-nt'), 'sleeve agreed');
  await page.click('#cl-pick', { trial: true });
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.deepEqual((await state(page)).checks[0].items.map((x) => [x.status, x.note]), [['new', '']]);
  assert.deepEqual(await check(page, '#cl-run'), [['Wall', 'Pipe', 150, 'active']]);
  // the check itself undone: the form for one again
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Control+z');
  const undone = await state(page);
  assert.deepEqual([undone.checks.length, undone.form.a.file, undone.note], [0, 'm1', 'Undone: Check added.']);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('one file in itself: the beam and the twin wall, not the slab on the wall; bars by the switch; categories ticked, left out; the arrow keys', async () => {
  const { page, errors } = await open({ files: [glb(STRUCTURE, 'Structure')] });
  // exploded: checked as built, and put together again to look at a clash
  await page.click('#tb-explode');
  await page.fill('#explode-amount', '80');
  await page.click('#tb-clashes');
  assert.equal(await page.getAttribute('#cl-name', 'placeholder'), 'Structure, in itself');
  assert.deepEqual(await check(page), [['Twin 1', 'Twin 2', 100, 'new'], ['Wall', 'Beam', 20, 'new']]);
  // bars in concrete too
  await page.click('#cl-edit');
  await page.uncheck('#cl-usual');
  assert.deepEqual(await check(page), [['Twin 1', 'Twin 2', 100, 'active'], ['Slab', 'Bar', 100, 'new'], ['Wall', 'Beam', 20, 'active']]);
  // a short list is open; the next one with the arrow keys, its group opened on the way
  assert.equal(await page.locator('#cl-list .cl-go').count(), 3);
  for (const g of await page.locator('.cl-gh').all()) await g.click();
  assert.equal(await page.locator('#cl-list .cl-go').count(), 0);
  await page.locator('.cl-gh').first().click();
  assert.equal(await page.evaluate(() => window.viewer.state().explode.amount), 0.8);
  await page.locator('.cl-go').first().click();
  assert.equal(await page.evaluate(() => window.viewer.state().explode.amount), 0);
  const was = (await state(page)).looked;
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.locator('#cl-list li[aria-current]').count(), 1);
  assert.equal(await page.locator('#cl-list .cl-go').count(), 3);
  assert.notDeepEqual((await state(page)).looked, was);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  assert.deepEqual((await state(page)).looked, was);
  // Escape: exploded again, as it was; exploded by hand while one is looked at: that ends it, its lines and label with it
  await page.keyboard.press('Escape');
  assert.deepEqual([await page.evaluate(() => window.viewer.state().explode.amount), (await state(page)).looked], [0.8, null]);
  await page.locator('.cl-go').first().click();
  await label(page);
  await page.click('#tb-explode');
  await page.fill('#explode-amount', '30');
  const apart = await state(page);
  assert.deepEqual([apart.looked, apart.label, apart.lines, await page.evaluate(() => window.viewer.state().explode.amount)], [null, null, 0, 0.3]);
  await page.click('#tb-clashes');
  // a note typed, then ↓ clicked: the note is kept and the next one is shown, with one click
  await page.locator('.cl-go').first().click();
  await page.fill('.cl-more [data-note]', 'ask');
  const next = await page.locator('.cl-more [data-step="1"]').boundingBox(), first = (await state(page)).looked;
  await page.mouse.move(next.x + next.width / 2, next.y + next.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(60);
  await page.mouse.up();
  const then = await state(page);
  assert.notDeepEqual(then.looked, first);
  assert.deepEqual(then.checks[0].items.filter((x) => x.note).map((x) => [x.a, x.note]), [[first.a, 'ask']]);
  assert.equal(await page.textContent('.cl-nt'), 'ask');
  // a status chosen: the arrow keys go on from there
  await page.selectOption('.cl-more [data-set]', 'active');
  await page.selectOption('.cl-more [data-set]', 'new');
  await page.keyboard.press('ArrowUp');
  assert.deepEqual((await state(page)).looked, first);
  await page.fill('.cl-more [data-note]', '');
  await page.press('.cl-more [data-note]', 'Enter');
  assert.match((await state(page)).note, /^Note cleared\. Undo$/);
  // two categories left out, for good
  await page.selectOption('#cl-by', 'categories');
  await page.keyboard.press('Escape');
  const floors = page.locator('.cl-g', { hasText: 'Floors × Structural Rebar' });
  if (await floors.locator('.cl-gh').getAttribute('aria-expanded') === 'false') await floors.locator('.cl-gh').click();
  await floors.locator('[data-ga="skip"]').click();
  assert.match((await state(page)).note, /^Floors × Structural Rebar left out, 1 clash\. Undo$/);
  assert.deepEqual((await check(page, '#cl-run')).map((x) => x[0]), ['Twin 1', 'Wall']);
  // only the walls ticked on one side
  await page.click('#cl-edit');
  assert.equal(await page.locator('.cl-skips button').count(), 1);
  await page.click('[data-side="b"] summary');
  await page.click('[data-side="b"] [data-ticks="none"]');
  await page.click('#cl-go');
  assert.equal((await state(page)).note, 'Nothing is on side B.');
  await page.check('[data-side="b"] [data-cat="Walls"]');
  await page.click('[data-side="a"] summary');
  await page.uncheck('[data-side="a"] [data-cat="Walls"]');
  assert.deepEqual((await state(page)).form.a.categories, ['Floors', 'Structural Framing', 'Structural Rebar']);
  // found the other way round, it is the same clash; the twin is not looked at any more
  assert.deepEqual(await check(page), [['Beam', 'Wall', 20, 'active']]);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('distance and free height; a limit that is none; the elements selected as a side, and what the filter shows; units', async () => {
  const { page, errors } = await open();
  await page.click('#tb-clashes');
  await page.selectOption('#cl-kind', 'distance');
  assert.equal(await page.inputValue('#cl-limit'), '50 mm');
  // the pipe goes through the wall: nearer than near
  assert.deepEqual(await check(page), [['Wall', 'Pipe', -150, 'new'], ['Wall', 'Duct', 30, 'new']]);
  await row(page, 'Duct').click();
  assert.equal(await label(page), '30 mm apart');
  // the lowest beam over the road; the walls stand 3.9 m over it
  await page.click('#cl-new');
  assert.equal((await state(page)).looked, null, 'the form for another: no clash looked at');
  await page.selectOption('#cl-kind', 'height');
  await page.fill('#cl-limit', 'four');
  await page.click('#cl-go');
  assert.equal((await state(page)).note, 'Type a length such as 10 mm, or 4.5 m.');
  await page.fill('#cl-limit', '5.95');
  await page.click('[data-side="b"] summary');
  await page.click('[data-side="b"] [data-ticks="none"]');
  await page.check('[data-side="b"] [data-cat="Roads"]');
  assert.deepEqual(await check(page), [['Wall', 'Road', 3900, 'new'], ['Twin 1', 'Road', 3900, 'new'], ['Twin 2', 'Road', 3900, 'new'], ['Beam', 'Road', 5900, 'new']]);
  assert.equal(await page.locator('#cl-pick option').count(), 2);
  await row(page, 'Beam').click();
  assert.equal(await label(page), '5.900 m high');
  await page.click('#settings-toggle');
  await page.selectOption('#set-units select >> nth=0', 'mm');
  assert.equal((await label(page)).replace(/\s/g, ''), '5,900mmhigh');
  await page.keyboard.press('Escape');

  // side A: a file; side B: what the filter shows (what a new check starts from while there is one)
  await page.click('#tb-filter');
  await page.fill('#f-search', 'Pipe');
  await page.press('#f-search', 'Enter');
  await page.click('#tb-clashes');
  await page.click('#cl-new');
  await page.selectOption('[data-side="a"] [data-src]', 'f:m1');
  assert.equal((await state(page)).form.b.filter.search, 'Pipe');
  assert.deepEqual(await check(page), [['Wall', 'Pipe', 150, 'new']]);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('a file moved: said, and run again the clash is resolved; Save file, a View and Excel keep it all', async () => {
  const { page, errors } = await open();
  await page.click('#tb-clashes');
  await check(page);
  await row(page, 'Pipe').click();
  // a View keeps the clash looked at
  await page.click('#tb-views');
  assert.equal((await state(page)).looked !== null, true, 'another card: the clash stays');
  await page.fill('#v-name', 'The pipe');
  await page.press('#v-name', 'Enter');
  assert.match(await page.textContent('#v-list .v-sum'), /clash/);
  await page.click('#vis-clash');
  await page.click('#v-list [data-a="go"]');
  assert.equal(await label(page), '150 mm deep');
  assert.equal(await page.isVisible('#clashes'), true);
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#cl-xlsx')]);
  const rows = await readXlsx(new Uint8Array(fs.readFileSync(await file.path())));
  const text = rows.map((r) => Array.from(r, (c) => (c && typeof c === 'object' ? c.v ?? c.text : c) ?? '').map(String));
  const line = text.find((r) => r.includes('Wall'));
  assert.ok(line, JSON.stringify(text));
  assert.deepEqual(line.slice(0, 6), ['1', 'New', 'Walls', 'Wall', '1', 'L1']);
  assert.deepEqual(line.slice(6, 13), ['Structure', 'Pipes', 'Pipe', '11', 'L1', 'Services', '150']);
  assert.ok(line[13] >= 4 && line[13] <= 4.1 && line[14] >= 0 && line[14] <= 0.3 && line[15] >= 1 && line[15] <= 1.1, `the point, z up: ${line.slice(13, 16)}`);

  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#tb-save')]), saved = path.join(OUT, 'clash-saved.html');
  await dl.saveAs(saved);
  assert.deepEqual(errors(), []);
  await page.close();

  const again = await open({ file: saved, files: [1, 2] });
  const shown = await label(again.page), s = await state(again.page);
  assert.deepEqual([s.checks[0].name, s.checks[0].counts.new, shown], ['Structure × Services', 1, '150 mm deep'], 'opened on the clash, as it was left');
  assert.equal(s.colours.Pipe, '#7a5cf0');
  assert.equal(await again.page.isVisible('#cl-old'), false, 'nothing has changed since it ran');
  // the services moved out of the wall
  await again.page.click('#tb-files');
  await again.page.click('#fl-list li[data-key="m2"] [data-a="move"]');
  await again.page.fill('#fl-list .fl-move input[data-axis="1"]', '5');
  await again.page.click('#fl-list .fl-move [data-a="apply"]');
  assert.equal((await state(again.page)).looked, null, 'where it was is not where it is');
  await again.page.click('#tb-clashes');
  assert.match(await again.page.textContent('#cl-old'), /^Moved or replaced since it ran: Services\. Run it again\.$/);
  assert.deepEqual(await check(again.page, '#cl-run'), [['Wall', 'Pipe', 150, 'resolved']]);
  assert.match((await state(again.page)).note, /1 resolved/);
  assert.equal(await again.page.isVisible('#cl-old'), false);
  await again.page.click('#cl-del');
  assert.equal((await state(again.page)).checks.length, 0);
  assert.notEqual((await state(again.page)).form, null, 'none left: the form for one');
  await again.page.click('#cl-note .link');
  assert.equal((await state(again.page)).checks.length, 1);
  assert.deepEqual(again.errors(), []);
  await again.page.close();
});

test('a file replaced by one as large, taken out, put back, another added: said on the card; a run without a file it needs finds nothing, and says why', async () => {
  const { page, errors } = await open();
  const old = async () => { await page.click('#tb-clashes'); const t = await page.isVisible('#cl-old') ? await page.textContent('#cl-old') : ''; return t; };
  const files = () => page.click('#tb-files');
  await page.click('#tb-clashes');
  await check(page);
  // the same elements in the same place, the pipe 2 m along: another version
  await files();
  const version = SERVICES.map((e) => (e.id === 11 ? { ...e, solid: box(4, 1, 1, 4.1, 1.1, 3) } : e));
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#fl-list li[data-key="m2"] [data-a="replace"]')]);
  await chooser.setFiles([glb(version, 'Services v2')]);
  await page.waitForFunction(() => window.viewer.models().some((m) => m.name === 'Services v2'));
  assert.equal(await old(), 'Moved or replaced since it ran: Services v2. Run it again.');
  assert.deepEqual(await check(page, '#cl-run'), [['Wall', 'Pipe', 150, 'resolved']]);
  assert.equal(await page.isVisible('#cl-old'), false);
  // taken out: its clashes stay, a run says what is missing
  await files();
  await page.click('#fl-list li[data-key="m2"] [data-a="remove"]');
  assert.equal(await old(), 'Not in the scene: Services v2. Its clashes stay as they were.');
  assert.equal(await page.textContent('#cl-pick option'), 'Structure × Services v2', 'called as it was');
  await page.click('#cl-run');
  assert.deepEqual([(await state(page)).note, (await found(page)).map((x) => x[3])], ['Nothing is on side B: Services v2 is not in the scene. What was found before stays.', ['resolved']]);
  // put back: as it was
  await files();
  await page.click('#fl-list [data-a="putback"]');
  await page.waitForFunction(() => window.viewer.models().length === 2);
  assert.equal(await old(), '');
  // a check of all files, and one more file
  await page.click('#cl-new');
  for (const side of ['a', 'b']) await page.selectOption(`[data-side="${side}"] [data-src]`, 'all');
  await check(page);
  assert.equal(await page.isVisible('#cl-old'), false);
  await files();
  await page.setInputFiles('#fl-input', [glb(SERVICES, 'More')]);
  await page.waitForFunction(() => window.viewer.models().length === 3);
  assert.equal(await old(), 'Added since it ran: More. Run it again.');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('what is shown now as a side: what is hidden by hand stays out of it, what a newer version brings is in; isolated by hand, only those', async () => {
  const { page, errors } = await open();
  // selected from the filter's list, then hidden (or isolated)
  const byHand = async (name, how) => {
    await page.click('#tb-filter');
    await page.locator('#f-list button', { hasText: name }).first().click();
    await page.click(`#pk-${how}`);
    await page.click('#tb-filter');
  };
  await byHand('Duct', 'hide');
  await page.click('#tb-clashes');
  await page.selectOption('#cl-kind', 'distance');
  await page.selectOption('[data-side="b"] [data-src]', 'shown');
  const { b } = (await state(page)).form, key = await page.evaluate(() => window.viewer.elements().find((e) => e.type === 'Duct').key);
  assert.deepEqual([b.keys, b.filter, b.without], [null, null, { keys: [key], files: [] }]);
  assert.equal(await page.locator('[data-side="b"] [data-src] option:checked').textContent(), 'What is shown now');
  assert.equal(await page.locator('[data-side="b"] > .note').textContent(), 'Without what is hidden');
  await page.click('[data-side="b"] summary');
  await page.click('[data-side="b"] [data-ticks="none"]');
  for (const c of ['Pipes', 'Ducts']) if (await page.locator(`[data-side="b"] [data-cat="${c}"]`).count()) await page.check(`[data-side="b"] [data-cat="${c}"]`);
  assert.deepEqual(await check(page), [['Wall', 'Pipe', -150, 'new']], 'the duct, 30 mm off, was hidden');
  // the next version has one more pipe
  await page.click('#tb-files');
  const more = [...SERVICES, { id: 14, name: 'Pipe 2', category: 'Pipes', solid: box(5, 1, -1, 5.1, 1.1, 1) }];
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#fl-list li[data-key="m2"] [data-a="replace"]')]);
  await chooser.setFiles([glb(more, 'Services v2')]);
  await page.waitForFunction(() => window.viewer.models().some((m) => m.name === 'Services v2'));
  await page.click('#tb-clashes');
  assert.deepEqual(await check(page, '#cl-run'), [['Wall', 'Pipe', -150, 'active'], ['Wall', 'Pipe 2', -150, 'new']]);
  // isolated by hand
  await byHand('Pipe', 'isolate');
  await page.click('#tb-clashes');
  await page.click('#cl-new');
  await page.selectOption('[data-side="b"] [data-src]', 'shown');
  assert.equal((await state(page)).form.b.keys.length, 1);
  // a file unticked in the filter stays out when it is replaced, whatever the new one is called
  await page.click('#cl-cancel');
  await page.click('#vis-all');
  await page.click('#tb-filter');
  await page.locator('#f-facets summary', { hasText: 'File' }).click();
  await page.locator('#f-facets label', { hasText: 'Services v2' }).locator('input').uncheck();
  await page.click('#tb-clashes');
  await page.click('#cl-new');
  assert.deepEqual((await state(page)).form.b.filter.files, ['m2']);
  const count = () => page.locator('[data-side="b"] summary .off').textContent(), were = await count();
  await check(page);
  await page.click('#tb-files');
  const [again] = await Promise.all([page.waitForEvent('filechooser'), page.click('#fl-list li[data-key="m2"] [data-a="replace"]')]);
  await again.setFiles([glb(more, 'Services v3')]);
  await page.waitForFunction(() => window.viewer.models().some((m) => m.name === 'Services v3'));
  await page.click('#tb-clashes');
  await page.click('#cl-edit');
  assert.deepEqual([were, await count()], ['6 of 10 elements', '6 of 10 elements']);
  assert.deepEqual(errors(), []);
  await page.close();
});

// waterproofing, HI: a type in two categories, 20 mm in the wall and 30 mm in the slab, the beam through it
const MEMBRANE = [
  { id: 1, name: 'Wall', category: 'Walls', solid: box(0, 0, -0.3, 6, 3, 0) },
  { id: 2, name: 'Slab', category: 'Floors', solid: box(-1, 2.95, -3, 7, 3.2, 1) },
  { id: 3, name: 'Beam', category: 'Structural Framing', solid: box(2, 2, -0.15, 2.3, 2.5, 3) },
  { id: 4, name: 'HI roof', type: 'HI', category: 'Roofs', solid: box(-1, 3.17, -3, 7, 3.25, 1) },
  { id: 5, name: 'HI wall', type: 'HI', category: 'Walls', solid: box(0, 0, -0.02, 6, 2.9, 0.05) },
];

test('a type left out from a clash, in every category and with its clashes; back with their status and note; found in the form; one element; Save file, Excel', async () => {
  const { page, errors } = await open({ files: [glb(MEMBRANE, 'Bridge')] });
  await page.click('#tb-clashes');
  const pairs = async () => (await found(page)).map(([a, b, , status]) => [[a, b].sort().join(' '), status].join(': ')).sort();
  await check(page);
  assert.deepEqual(await pairs(), ['Beam HI: new', 'Beam Wall: new', 'HI Slab: new', 'HI Wall: new', 'Slab Wall: new']);
  const wall = page.locator('#cl-list .cl-go').filter({ hasText: 'Wall' }).filter({ hasText: 'HI' });
  await wall.click();
  await page.selectOption('.cl-more [data-set]', 'accepted');
  await page.click('#cl-status [data-st="accepted"]');
  await page.fill('.cl-more [data-note]', 'as drawn');
  await page.press('.cl-more [data-note]', 'Enter');
  // its two elements can each be left out: all of the type, or that one
  const out = (name) => page.locator('.cl-elr', { hasText: name }).locator('[data-out]');
  await out('HI').click();
  assert.deepEqual(await page.locator('.cl-outs button').allTextContents(), ['All “HI” (2)', 'Only this one']);
  await out('HI').click();
  assert.equal(await page.locator('.cl-outs').count(), 0);
  await out('HI').click();
  await page.click('[data-outof="type"]');
  let s = await state(page);
  assert.match(s.note, /^HI left out, 3 clashes\. Undo$/);
  assert.deepEqual([s.looked, s.checks[0].out, s.checks[0].aside, await page.textContent('#cl-left'), await page.isVisible('#cl-old')], [null, [{ type: 'HI' }], 3, 'Left out: HI', false]);
  assert.deepEqual(await pairs(), ['Beam Wall: new', 'Slab Wall: new']);
  await page.click('#cl-note .link');
  assert.deepEqual([(await pairs()).length, await page.isVisible('#cl-left')], [5, false]);
  await wall.click();
  await out('HI').click();
  await page.click('[data-outof="type"]');
  await check(page, '#cl-run');
  assert.deepEqual(await pairs(), ['Beam Wall: active', 'Slab Wall: active'], 'nothing resolved: they are not looked at');
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#cl-xlsx')]);
  assert.match(JSON.stringify(await readXlsx(new Uint8Array(fs.readFileSync(await file.path())))), /2 clashes · run [^"]* · Left out: HI/);

  // kept in the file, and put back there
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#tb-save')]), saved = path.join(OUT, 'clash-out.html');
  await dl.saveAs(saved);
  assert.deepEqual(errors(), []);
  await page.close();
  const again = await open({ file: saved, files: [1] }), p = again.page;
  await p.click('#tb-clashes');
  assert.deepEqual([await p.textContent('#cl-left'), (await state(p)).checks[0].aside, await p.isVisible('#cl-old')], ['Left out: HI', 3, false]);
  await p.click('#cl-edit');
  assert.deepEqual(await p.locator('.cl-skips button').allTextContents(), ['HI (2) ×']);
  assert.equal(await p.locator('[data-side="a"] summary .off').textContent(), '3 elements');
  await p.click('.cl-skips button');
  assert.equal(await p.locator('[data-side="a"] summary .off').textContent(), '5 elements');
  await check(p);
  s = (await state(p)).checks[0];
  assert.deepEqual([s.items.length, s.items.filter((x) => x.status === 'accepted').map((x) => x.note), s.counts.active], [5, ['as drawn'], 4]);

  // a type found in the form: by the letters typed, Enter takes the first
  await p.click('#cl-edit');
  await p.click('.cl-leave summary');
  assert.deepEqual(await p.locator('#cl-types .nm').allTextContents(), ['Beam', 'HI', 'Slab', 'Wall']);
  assert.equal(await p.locator('#cl-types button', { hasText: 'HI' }).textContent(), 'HIRoofs, Walls2');
  await p.fill('#cl-find', 'sl');
  assert.deepEqual(await p.locator('#cl-types .nm').allTextContents(), ['Slab']);
  await p.press('#cl-find', 'Enter');
  assert.deepEqual([(await state(p)).form.out, await p.locator('#cl-types').textContent()], [[{ type: 'Slab' }], 'No type called that.']);
  await p.fill('#cl-find', '');
  await p.press('#cl-find', 'Enter');
  assert.deepEqual((await state(p)).form?.out, [{ type: 'Slab' }], 'Enter with nothing typed: not the check run');
  await p.locator('#cl-types button', { hasText: 'HI' }).click();
  assert.deepEqual(await p.locator('.cl-skips button').allTextContents(), ['Slab (1) ×', 'HI (2) ×']);
  assert.deepEqual((await check(p)).map((x) => x.slice(0, 2).sort()), [['Beam', 'Wall']]);
  await p.keyboard.press('Control+z');
  assert.equal((await state(p)).checks[0].items.length, 5);
  // all of a side left out: said, not run
  await p.click('#cl-edit');
  for (const t of ['Beam', 'HI', 'Slab', 'Wall']) { if (!await p.locator('.cl-leave').getAttribute('open').then((x) => x !== null)) await p.click('.cl-leave summary'); await p.locator('#cl-types button', { hasText: t }).click(); }
  await p.click('#cl-go');
  assert.equal((await state(p)).note, 'All of side A is left out.');
  await p.click('#cl-cancel');

  // only one of them
  await p.locator('#cl-list .cl-go').filter({ hasText: 'Slab' }).filter({ hasText: 'HI' }).click();
  await p.locator('.cl-elr', { hasText: 'HI' }).locator('[data-out]').click();
  await p.click('[data-outof="element"]');
  assert.match((await state(p)).note, /^HI left out, 1 clash\. Undo$/);
  assert.equal((await check(p, '#cl-run')).length, 4);
  await p.click('#cl-edit');
  assert.deepEqual(await p.locator('.cl-skips button').allTextContents(), ['HI 4 ×']);
  assert.deepEqual(again.errors(), []);
  await p.close();
});

test('a new check while a filter is on starts from what it shows, and says so; not touched, it follows the filter; with two files, of each file', async () => {
  const filterOut = async (page, type) => { await page.click('#tb-filter'); if (await page.locator('#f-facets details[data-facet="type"]').getAttribute('open') === null) await page.click('#f-facets details[data-facet="type"] summary'); await page.uncheck(`#f-facets details[data-facet="type"] input[value="${type}"]`); await page.click('#tb-clashes'); };
  const source = (page, k) => page.locator(`[data-side="${k}"] [data-src] option:checked`).textContent(), said = (page, k) => page.locator(`[data-side="${k}"] > .note`).allTextContents(), many = (page, k) => page.locator(`[data-side="${k}"] summary .off`).textContent();
  const { page, errors } = await open({ files: [glb(MEMBRANE, 'Bridge')] });
  await page.click('#tb-clashes');
  assert.deepEqual([await source(page, 'a'), await many(page, 'a'), await said(page, 'a')], ['Bridge', '5 elements', []]);
  await filterOut(page, 'HI');
  for (const k of ['a', 'b']) assert.deepEqual([await source(page, k), await many(page, k), await said(page, k)], ['What is shown now', '3 of 5 elements', ['By the filter']]);
  assert.equal(await page.getAttribute('#cl-name', 'placeholder'), 'Bridge: filter, in itself');
  // something chosen in it: it stays as it is, and says what it is
  await page.click('[data-side="b"] summary');
  await page.uncheck('[data-side="b"] [data-cat="Floors"]');
  await filterOut(page, 'Beam');
  assert.deepEqual([await source(page, 'a'), await many(page, 'a'), await said(page, 'a')], ['What was shown when chosen', '3 of 5 elements', ['By the filter, as it was when chosen']]);
  assert.deepEqual((await check(page)).map((x) => x.slice(0, 2).sort().join(' ')).sort(), ['Beam Wall', 'Slab Wall']);
  // the whole file again, by hand
  await page.click('#cl-new');
  assert.equal(await many(page, 'a'), '2 of 5 elements');
  for (const k of ['a', 'b']) await page.selectOption(`[data-side="${k}"] [data-src]`, 'f:m1');
  assert.equal((await check(page)).length, 5);
  assert.deepEqual(errors(), []);
  await page.close();

  const two = await open();
  await filterOut(two.page, 'Duct');
  assert.deepEqual([await source(two.page, 'a'), await source(two.page, 'b'), await many(two.page, 'a'), await many(two.page, 'b')], ['Structure: what is shown now', 'Services: what is shown now', '6 of 6 elements', '2 of 3 elements']);
  await two.page.selectOption('#cl-kind', 'distance');
  assert.deepEqual(await check(two.page), [['Wall', 'Pipe', -150, 'new']]);
  assert.deepEqual(two.errors(), []);
  await two.page.close();
});

test('distances: overlaps, what touches and gaps told apart, each on the list or off it; touching is off to start with', async () => {
  const near = { id: 7, name: 'Post', category: 'Structural Columns', solid: box(6.02, 0, -0.3, 6.3, 2.9, 0) };
  const { page, errors } = await open({ files: [glb([...STRUCTURE, near], 'Structure')] });
  await page.click('#tb-clashes');
  await page.selectOption('#cl-kind', 'distance');
  assert.deepEqual(await check(page), [['Twin 1', 'Twin 2', -100, 'new'], ['Wall', 'Beam', -20, 'new'], ['Wall', 'Slab', 0, 'new'], ['Wall', 'Post', 20, 'new']]);
  const chips = () => page.locator('#cl-near button').evaluateAll((l) => l.map((b) => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? ' on' : ''}`));
  const values = () => page.locator('.cl-go .v').allTextContents().then((l) => l.sort());
  assert.deepEqual([await chips(), await values()], [['Overlap 2 on', 'Touch 1', 'Gap 1 on'], ['100 mm deep', '20 mm', '20 mm deep']]);
  await page.click('#cl-near [data-near="touch"]');
  await row(page, 'Slab').click();
  assert.deepEqual([await label(page), (await values()).includes('touch')], ['They touch', true]);
  await row(page, 'Twin 2').click();
  assert.equal(await label(page), '100 mm deep');
  await page.keyboard.press('Escape');
  for (const k of ['overlap', 'touch', 'gap']) await page.click(`#cl-near [data-near="${k}"]`);
  assert.equal(await page.textContent('#cl-list'), 'None listed: Overlap, Touch and Gap above say which are.');
  // a check of another kind has none of it
  await page.click('#cl-new');
  await check(page);
  assert.equal(await page.isVisible('#cl-near'), false);
  assert.deepEqual(errors(), []);
  await page.close();
});

// three walls in a row, each through the next
const ROW = [
  { id: 1, name: 'First', category: 'Walls', solid: box(0, 0, 0, 5, 3, 0.2) },
  { id: 2, name: 'Middle', category: 'Walls', solid: box(4, 0, -4, 4.3, 3, 4) },
  { id: 3, name: 'Last', category: 'Walls', solid: box(3, 0, 3, 8, 3, 3.2) },
];

test('one file in itself, by element: each with all of its clashes; the arrow keys go through them', async () => {
  const { page, errors } = await open({ files: [glb(ROW, 'Row')] });
  await page.click('#tb-clashes');
  assert.equal((await check(page)).length, 2);
  assert.deepEqual(await page.locator('#cl-by option').allTextContents(), ['Categories', 'Types', 'Element', 'Level', 'Status']);
  await page.selectOption('#cl-by', 'element');
  assert.deepEqual((await page.locator('.cl-gh').allTextContents()).map((t) => t.replace(/\s+/g, ' ')), ['Middle2', 'First1', 'Last1']);
  const at = () => page.evaluate(() => [...document.querySelectorAll('#cl-list li')].findIndex((li) => li.getAttribute('aria-current')));
  await page.locator('.cl-go').nth(0).click();
  const seen = [await at()];
  for (let k = 0; k < 4; k++) { await page.keyboard.press('ArrowDown'); seen.push(await at()); }
  assert.deepEqual(seen, [0, 1, 2, 3, 3]);
  assert.equal(await page.locator('#cl-list li[aria-current]').count(), 1);
  assert.equal(await page.locator('#cl-list li').count(), 4);
  // by status, set to another: it goes with its group
  await page.selectOption('#cl-by', 'status');
  await page.selectOption('.cl-more [data-set]', 'accepted');
  assert.equal(await page.locator('.cl-g', { hasText: 'Accepted' }).locator('li[aria-current]').count(), 1);
  assert.deepEqual(errors(), []);
  await page.close();
});

// a plate of 8 mm: a rod right through it, a stud 5 mm into it
const THIN = [
  { id: 1, name: 'Plate', category: 'Plates', solid: box(0, 0, 0, 1, 1, 0.008) },
  { id: 2, name: 'Rod', category: 'Rods', solid: box(0.5, 0.5, -0.5, 0.51, 0.51, 0.5) },
  { id: 3, name: 'Stud', category: 'Rods', solid: box(0.2, 0.2, 0.003, 0.21, 0.21, 0.5) },
];

test('something thinner than the limit, gone right through: found and said so, in Excel and in the file too', async () => {
  const { page, errors } = await open({ files: [glb(THIN, 'Steel')] });
  await page.click('#tb-clashes');
  assert.deepEqual(await check(page), [['Plate', 'Rod', 8, 'new']], 'the stud goes in less than the limit');
  assert.equal(await page.textContent('.cl-go .v'), 'through 8 mm');
  await page.locator('.cl-go').click();
  assert.equal(await label(page), 'Right through, 8 mm');
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#cl-xlsx')]);
  const rows = await readXlsx(new Uint8Array(fs.readFileSync(await file.path())));
  const text = rows.map((r) => Array.from(r, (c) => (c && typeof c === 'object' ? c.v ?? c.text : c) ?? '').map(String)), at = text.find((r) => r.includes('Right through')).indexOf('Right through');
  assert.equal(text.find((r) => r.includes('Rod'))[at], 'yes');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#tb-save')]), saved = path.join(OUT, 'clash-thin.html');
  await dl.saveAs(saved);
  assert.deepEqual(errors(), []);
  await page.close();
  const again = await open({ file: saved, files: [1] });
  assert.equal(await label(again.page), 'Right through, 8 mm');
  assert.deepEqual(again.errors(), []);
  await again.page.close();
});

test('where a page may start no worker, it does the work itself; a run stopped keeps what was found', async () => {
  const { page, errors } = await open({ init: () => { window.Worker = class { constructor() { throw new Error('not here'); } }; } });
  await page.click('#tb-clashes');
  assert.deepEqual(await check(page), [['Wall', 'Pipe', 150, 'new']]);
  await page.evaluate(() => { document.querySelector('#cl-run').click(); document.querySelector('#cl-stop').click(); });
  await page.waitForFunction(() => !window.viewer.clashes().running);
  assert.match((await state(page)).note, /^Stopped\. What was found before stays\./);
  assert.deepEqual(await found(page), [['Wall', 'Pipe', 150, 'new']]);
  assert.deepEqual(errors(), []);
  await page.close();
});
