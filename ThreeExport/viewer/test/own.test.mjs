// Own parameters in the page (ownparams.js; words in CONTEXT.md): made and filled in the details
// panel, read by Filter, search, Colour by and Quantities, renamed and deleted with everything
// that uses them following, one Undo history with Hide and Isolate, kept by Save file.
// Opens tests/out/synthetic.html (written by the C# tests) in headless Chromium.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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

async function open({ file = synthetic, viewport = { width: 1280, height: 800 } } = {}) {
  const page = await browser.newPage({ viewport, reducedMotion: 'reduce', acceptDownloads: true });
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
/** The own values of the elements with these ids: [{ name: text }]. */
const ownOf = async (page, ids) => { const all = await els(page); return ids.map((id) => all.find((e) => e.id === id).own); };

/** Elements found by clicking across the middle of the canvas. */
async function spots(page, n) {
  const box = await page.locator('#viewport canvas').boundingBox();
  const y = box.y + box.height / 2;
  const found = [];
  for (let fx = 0.3; fx <= 0.68 && found.length < n; fx += 0.02) {
    const x = box.x + box.width * fx;
    await page.mouse.click(x, y);
    const id = (await state(page)).selected;
    if (id != null && !found.some((s) => s.id === id)) found.push({ x, y, id });
  }
  await page.keyboard.press('Escape');
  assert.equal(found.length, n, `${n} elements across the canvas`);
  return found;
}
async function clickAt(page, s, key) {
  if (key) await page.keyboard.down(key);
  await page.mouse.click(s.x, s.y);
  if (key) await page.keyboard.up(key);
}

/** + Add in the details panel: name, kind, unit or values. */
async function addParam(page, name, kind, { unit, values } = {}) {
  await page.click('#panel .own [data-own-act="add"]');
  await page.fill('#panel .own-add [name="name"]', name);
  await page.selectOption('#panel .own-add [name="kind"]', kind);
  if (unit != null) await page.fill('#panel .own-add [name="unit"]', unit);
  if (values) await page.fill('#panel .own-add [name="list"]', values.join('\n'));
  await page.click('#panel .own-add [type="submit"]');
}
const field = (page, name) => page.locator(`#panel .own tr[data-name="${name}"] .own-in`);
const note = (page) => page.textContent('#panel .own-note');
/** Types a value into a field and presses Enter. */
async function typeIn(page, name, text) {
  await field(page, name).fill(text);
  await field(page, name).press('Enter');
}

test('Own parameters: made in the details panel, filled in on one or several (varies, ×), a list grows; one Undo with Hide', async () => {
  const { page, errors } = await open();
  const [a, b, c] = await spots(page, 3);
  await clickAt(page, a);
  assert.match(await page.textContent('#panel .own'), /Own parameters/);
  assert.equal(await page.locator('#panel .own [data-own-act="manage"]').count(), 0, 'nothing to manage yet');

  // a name a file has is refused, with one that is free offered
  await addParam(page, 'Comments', 'text');
  assert.match(await note(page), /A file has a parameter "Comments" already/);
  await page.click('#panel .own-note [data-own-act="use-name"]');
  assert.equal(await page.inputValue('#panel .own-add [name="name"]'), 'Comments (own)');
  await page.click('#panel .own-add [data-own-act="cancel"]');

  await addParam(page, 'Status', 'list', { values: ['Planned', 'Poured'] });
  assert.match(await note(page), /^Added Status\. Undo$/);
  await addParam(page, 'Pour', 'number', { unit: 'm³' });
  await addParam(page, 'Done', 'yesno');
  await addParam(page, 'Poured on', 'date');
  assert.deepEqual(await page.$$eval('#panel .own tr[data-name]', (l) => l.map((r) => r.dataset.name)), ['Status', 'Pour', 'Done', 'Poured on']);

  // one element
  await typeIn(page, 'Pour', '12,5');
  assert.deepEqual(await ownOf(page, [a.id]), [{ Pour: '12.5 m³' }]);
  assert.match(await note(page), /^Pour = 12\.5 m³ on 1 element\. Undo$/);
  await typeIn(page, 'Pour', 'lots');
  assert.match(await note(page), /Not a number/);
  assert.equal(await field(page, 'Pour').getAttribute('aria-invalid'), 'true');
  assert.deepEqual(await ownOf(page, [a.id]), [{ Pour: '12.5 m³' }], 'unchanged');
  await field(page, 'Pour').fill('99');
  await field(page, 'Pour').press('Escape');
  assert.equal(await field(page, 'Pour').inputValue(), '12.5', 'Esc puts it back');

  // three selected: different values say "varies"; a value typed goes on all of them; × clears all
  await clickAt(page, b, 'Control');
  await clickAt(page, c, 'Control');
  assert.equal(await field(page, 'Pour').inputValue(), '');
  assert.equal(await field(page, 'Pour').getAttribute('placeholder'), 'varies');
  await typeIn(page, 'Pour', '3');
  assert.deepEqual(await ownOf(page, [a.id, b.id, c.id]), [{ Pour: '3 m³' }, { Pour: '3 m³' }, { Pour: '3 m³' }]);
  assert.match(await note(page), /on 3 elements/);
  await field(page, 'Done').selectOption('yes');
  await field(page, 'Poured on').fill('2026-12-10');
  // a value not in the list: Add it
  await typeIn(page, 'Status', 'Checked');
  assert.match(await note(page), /“Checked” is not in the list of Status/);
  await page.click('#panel .own-note [data-own-act="add-value"]');
  assert.deepEqual((await ownOf(page, [a.id]))[0], { Pour: '3 m³', Status: 'Checked', Done: 'Yes', 'Poured on': '2026-12-10' });
  assert.deepEqual((await page.evaluate(() => window.viewer.ownDefs())).find((d) => d.name === 'Status').list, ['Planned', 'Poured', 'Checked']);
  await page.click('#panel .own tr[data-name="Done"] .own-clear');
  assert.deepEqual((await ownOf(page, [a.id, b.id, c.id])).map((o) => o.Done), [undefined, undefined, undefined]);

  // one Undo history: Hide, then Ctrl+Z takes back the Hide first, then the own changes
  await page.click('#pick .pk-main[data-act="hide"]');
  assert.equal((await state(page)).hidden, 3);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  assert.equal((await state(page)).hidden, 0, 'the Hide first');
  assert.equal((await ownOf(page, [a.id]))[0].Done, undefined);
  await page.keyboard.press('Control+z');
  assert.equal((await ownOf(page, [a.id]))[0].Done, 'Yes', 'then the × on Done');
  await page.keyboard.press('Control+z');
  assert.equal((await ownOf(page, [a.id]))[0].Status, undefined, 'then the list value');
  assert.deepEqual((await page.evaluate(() => window.viewer.ownDefs())).find((d) => d.name === 'Status').list, ['Planned', 'Poured'],
    'the value added to the list goes with it');
  assert.deepEqual(errors(), []);
  await page.close();
});

/** Synthetic page with Status and Pour on the first walls, made through the panel. Returns { page, errors, walls }. */
async function withValues(file = synthetic) {
  const { page, errors } = await open({ file });
  const all = await els(page);
  const walls = all.filter((e) => e.category === 'Walls').slice(0, 4).map((e) => e.id);
  // from the filter's list: a search that keeps all four listed (one for each would leave out the others)
  await page.click('#tb-filter');
  await page.fill('#f-search', 'walls');
  await page.locator('#f-search').press('Enter');
  for (const [i, id] of walls.entries()) {
    await page.click(`#f-list button[data-i="${all.findIndex((e) => e.id === id)}"]`, i ? { modifiers: ['Control'] } : {});
  }
  assert.deepEqual((await state(page)).selection, walls);
  await page.fill('#f-search', '');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');
  if (!(await page.locator('#panel .own tr[data-name="Status"]').count())) {
    await addParam(page, 'Status', 'list', { values: ['Planned', 'Poured', 'Checked'] });
    await addParam(page, 'Pour', 'number', { unit: 'm³' });
  }
  await typeIn(page, 'Status', 'Poured');
  await typeIn(page, 'Pour', '2.5');
  return { page, errors, walls, all };
}

test('Own parameters work like any parameter: Filter, search, Colour by (the list\'s order), Quantities', async () => {
  const { page, errors, walls } = await withValues();
  await page.keyboard.press('Escape');
  // Filter: a rule and the search
  await page.click('#tb-filter');
  await page.click('#f-add');
  await page.fill('#f-rules .rule .r-name', 'Status');
  await page.selectOption('#f-rules .rule .r-op', 'eq');
  await page.fill('#f-rules .rule .r-val', 'poured');
  await page.locator('#f-search').press('Enter');
  assert.deepEqual((await els(page)).filter((e) => e.match).map((e) => e.id).sort(), [...walls].sort());
  assert.ok(await page.$eval('#f-names', (dl) => [...dl.options].some((o) => o.value === 'Status')), 'in the names offered');
  await page.click('#f-rules .rule .r-del');
  await page.fill('#f-search', 'poured');
  await page.locator('#f-search').press('Enter');
  assert.deepEqual((await els(page)).filter((e) => e.match).map((e) => e.id).sort(), [...walls].sort(), 'search finds own values');
  await page.fill('#f-search', '');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');
  // Colour by: the list's order
  await page.click('#tb-colour');
  await page.fill('#c-field', 'Status');
  await page.locator('#c-field').press('Enter');
  const legend = await page.$$eval('#c-legend li', (l) => l.map((x) => x.textContent));
  assert.match(legend[0], /Poured/);
  assert.match(legend[legend.length - 1], /\(none\)/);
  await page.click('#c-close');
  // Quantities: group by Status, sum Pour
  await page.click('#tb-qto');
  await page.fill('#q-group-add', 'Status');
  await page.locator('#q-group-add').press('Enter');
  await page.fill('#q-col-add', 'Pour');
  await page.locator('#q-col-add').press('Enter');
  const q = await page.evaluate(() => window.viewer.qto());
  const iPour = q.head.indexOf('Pour (m³)');
  assert.ok(iPour > 0, q.head.join(' | '));
  assert.equal(q.rows.find((r) => r.kind === 'total').cells[iPour], 10, '4 × 2.5 m³');
  assert.ok(q.rows.some((r) => r.kind === 'group' && r.cells.includes('Poured')), 'grouped by Status');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Manage: rename follows into the filter, colours, Quantities and saved views; delete asks, Ctrl+Z brings it back; Save file keeps them', async () => {
  const { page, errors, walls } = await withValues();
  // set up what uses Status: a filter rule, Colour by, a Quantities column, a saved view
  await page.keyboard.press('Escape');
  await page.click('#tb-filter');
  await page.click('#f-add');
  await page.fill('#f-rules .rule .r-name', 'Status');
  await page.selectOption('#f-rules .rule .r-op', 'has');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');
  await page.click('#tb-colour');
  await page.fill('#c-field', 'Status');
  await page.locator('#c-field').press('Enter');
  await page.click('#c-close');
  await page.click('#tb-views');
  await page.fill('#v-name', 'By status');
  await page.press('#v-name', 'Enter');
  await page.click('#v-close');

  // Manage: rename Status to State
  await page.click('#tb-filter');
  await page.click(`#f-list button[data-i]`);
  await page.click('#f-close');
  await page.click('#panel .own [data-own-act="manage"]');
  await page.fill('#panel .own-manage li[data-name="Status"] .own-rename', 'State');
  await page.locator('#panel .own-manage li[data-name="Status"] .own-rename').press('Enter');
  assert.match(await note(page), /^Renamed Status to State\. Undo$/);
  assert.equal(await page.inputValue('#f-rules .rule .r-name'), 'State', 'the filter rule');
  assert.equal(await page.inputValue('#c-field'), 'State', 'Colour by');
  const saved = await page.evaluate(() => window.viewer.viewStates());
  assert.equal(saved[0].filter.rules[0].name, 'State', 'the saved view');
  assert.equal(saved[0].colour.field, 'State');
  assert.equal((await els(page)).filter((e) => e.own.State === 'Poured').length, 4);
  // a name a file has is refused
  await page.fill('#panel .own-manage li[data-name="State"] .own-rename', 'Mark');
  await page.locator('#panel .own-manage li[data-name="State"] .own-rename').press('Enter');
  assert.match(await note(page), /A file has a parameter "Mark" already/);

  // delete asks first, with how many values go
  let asked = null;
  page.once('dialog', (d) => { asked = d.message(); d.accept(); });
  await page.click('#panel .own-manage li[data-name="Pour"] [data-own-act="delete"]');
  assert.equal(asked, 'Delete Pour and its 4 values?');
  assert.deepEqual((await page.evaluate(() => window.viewer.ownDefs())).map((d) => d.name), ['State']);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  assert.deepEqual((await page.evaluate(() => window.viewer.ownDefs())).map((d) => d.name), ['State', 'Pour']);
  assert.equal((await els(page)).filter((e) => e.own.Pour === '2.5 m³').length, 4, 'with its values');

  // Save file: definitions and values; the copy opens with them
  await page.click('#panel .own [data-own-act="done"]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#tb-save')]);
  const file = path.join(out, 'own-saved.html');
  await dl.saveAs(file);
  assert.deepEqual(errors(), []);
  await page.close();
  const text = fs.readFileSync(file, 'utf8');
  const at = text.indexOf('<script id="pb-params" type="application/json">{');
  assert.ok(at > 0, 'the block is in the file');
  const copy = await open({ file });
  assert.deepEqual((await copy.page.evaluate(() => window.viewer.ownDefs())).map((d) => [d.name, d.kind]), [['State', 'list'], ['Pour', 'number']]);
  const back = (await els(copy.page)).filter((e) => e.own.State);
  assert.deepEqual(back.map((e) => e.id).sort(), [...walls].sort());
  assert.ok(back.every((e) => e.own.Pour === '2.5 m³'));
  assert.deepEqual(copy.errors(), []);
  await copy.page.close();
});

test('phones: own parameters are filled in from the details sheet', async () => {
  const { page, errors } = await open({ viewport: { width: 375, height: 812 }, file: path.join(out, 'own-saved.html') });
  const box = await page.locator('#viewport canvas').boundingBox();
  let id = null;
  for (let fy = 0.7; fy > 0.4 && id == null; fy -= 0.03) {
    for (let fx = 0.3; fx <= 0.7 && id == null; fx += 0.1) {
      await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
      id = (await state(page)).selected;
    }
  }
  assert.ok(id != null, 'tapped an element');
  await page.locator('#panel .own tr[data-name="State"] .own-in').scrollIntoViewIfNeeded();
  assert.ok(await page.isVisible('#panel .own tr[data-name="State"] .own-in'));
  await typeIn(page, 'State', 'Checked');
  assert.equal((await ownOf(page, [id]))[0].State, 'Checked');
  const fontSize = await field(page, 'State').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  assert.ok(fontSize >= 16, `no zoom on focus on phones: ${fontSize}px`);
  assert.deepEqual(errors(), []);
  await page.close();
});
