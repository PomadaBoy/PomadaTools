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
import { readXlsx, readXlsxBook } from '../src/ownimport.js';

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
  await page.click('#panel .pk-main[data-act="hide"]');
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
  await page.keyboard.press('Escape');   // the selected element's bar can float over the toolbar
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

/** The synthetic page with own parameters saved in it (Save file's block). */
function pageWithParams(name, params) {
  const html = fs.readFileSync(synthetic, 'utf8');
  const at = html.indexOf('<script id="model-glb"');
  const file = path.join(out, name);
  fs.writeFileSync(file, html.slice(0, at) + `<script id="pb-params" type="application/json">${JSON.stringify(params)}</script>` + html.slice(at));
  return file;
}
const blur = (page) => page.evaluate(() => document.activeElement?.blur());

test('Filter: Set value on every matching element, the count on its buttons; a list value added on the way; Clear; Ctrl+Z says so there', async () => {
  const file = pageWithParams('own-set.html', {
    version: 1, defs: [{ name: 'Status', kind: 'list', list: ['To do', 'Done'] }, { name: 'Pour', kind: 'number', unit: 'm³' }], values: {},
  });
  const { page, errors } = await open({ file });
  const all = await els(page);
  const walls = all.filter((e) => e.category === 'Walls').map((e) => e.id).sort();
  const n = walls.length;
  await page.click('#tb-filter');
  await page.click('#f-add');
  await page.fill('#f-rules .rule .r-name', 'Category');
  await page.selectOption('#f-rules .rule .r-op', 'eq');
  await page.fill('#f-rules .rule .r-val', 'Walls');
  await page.locator('#f-search').press('Enter');
  assert.deepEqual((await els(page)).filter((e) => e.match).map((e) => e.id).sort(), walls);
  await page.click('#f-set');
  assert.equal(await page.getAttribute('#f-set', 'aria-expanded'), 'true');
  assert.equal(await page.textContent('#fs-go'), `Set on ${n} elements`);
  assert.equal(await page.textContent('#fs-clear'), `Clear on ${n} elements`);
  assert.equal(await page.inputValue('#fs-param'), 'Status');

  // a value not in the list: asked first
  await page.fill('#fs-in', 'poured');
  await page.click('#fs-go');
  assert.equal(await page.textContent('#fs-note'), '“poured” is not in the list of Status. Add it');
  await page.click('#fs-note button');
  assert.equal(await page.textContent('#fs-note'), `Status = poured on ${n} elements. Undo`);
  const statusOf = async () => (await els(page)).filter((e) => e.own.Status).map((e) => e.id).sort();
  assert.deepEqual(await statusOf(), walls);
  assert.deepEqual((await page.evaluate(() => window.viewer.ownDefs())).find((d) => d.name === 'Status').list, ['To do', 'Done', 'poured']);

  // a number: a wrong one, then one with a decimal comma; Ctrl+Z
  await page.selectOption('#fs-param', 'Pour');
  assert.equal(await page.getAttribute('#fs-in', 'inputmode'), 'decimal');
  await page.fill('#fs-in', 'lots');
  await page.click('#fs-go');
  assert.equal(await page.textContent('#fs-note'), 'Pour: Not a number.');
  assert.ok(await page.$eval('#fs-note', (p) => p.classList.contains('error')));
  await page.fill('#fs-in', '2,5');
  await page.locator('#fs-in').press('Enter');
  assert.equal(await page.textContent('#fs-note'), `Pour = 2.5 m³ on ${n} elements. Undo`);
  assert.equal((await els(page)).find((e) => e.id === walls[0]).own.Pour, '2.5 m³');
  await blur(page);
  await page.keyboard.press('Control+z');
  assert.equal(await page.textContent('#fs-note'), `Undone: Pour = 2.5 m³ on ${n} elements.`);
  assert.equal((await els(page)).find((e) => e.id === walls[0]).own.Pour, undefined);

  // Clear; a narrower filter: the count follows
  await page.selectOption('#fs-param', 'Status');
  await page.click('#fs-clear');
  assert.equal(await page.textContent('#fs-note'), `Cleared Status on ${n} elements. Undo`);
  assert.deepEqual(await statusOf(), []);
  await page.fill('#f-search', String(walls[0]));
  await page.locator('#f-search').press('Enter');
  assert.equal(await page.textContent('#fs-go'), 'Set on 1 element');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Import: the Excel file of every element comes back with columns filled in; a preview first; one Undo; a dropped CSV goes to the import', async () => {
  const { page, errors } = await open();
  const all = await els(page);
  // Quantities, every element, to Excel: a Unique ID column after Element ID
  await page.click('#tb-qto');
  await page.check('#q-itemize');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#q-xlsx')]);
  const xfile = path.join(out, 'own-every.xlsx');
  await dl.saveAs(xfile);
  await page.click('#q-close');
  const rows = await readXlsx(new Uint8Array(fs.readFileSync(xfile)));
  const at = rows.findIndex((r) => r.includes('Unique ID'));
  const head = rows[at];
  assert.equal(head.indexOf('Unique ID'), head.indexOf('Element ID') + 1);
  const [iId, iU] = [head.indexOf('Element ID'), head.indexOf('Unique ID')];
  const items = rows.slice(at + 1).filter((r) => r[iU]);
  // a key is "m1/<UniqueId>", with "L<link>/" for an element of a linked model and "#2" for a second one
  const uidOf = (e) => e.key.split('/').pop().replace(/#\d+$/, '');
  assert.deepEqual(items.map((r) => r[iU]).sort(), all.map(uidOf).sort());
  const once = (list) => { const c = new Map(); for (const v of list) c.set(String(v), (c.get(String(v)) ?? 0) + 1); return (v) => c.get(String(v)) === 1; };
  const uidOnce = once(all.map(uidOf)), idOnce = once(all.map((e) => e.id));
  const pick = items.filter((r) => uidOnce(r[iU]) && idOnce(r[iId])).slice(0, 4);
  const idOf = (r) => all.find((e) => uidOf(e) === r[iU]).id;

  // filled in, as a European Excel saves CSV: four rows of the scene (one by its Element ID only), one of none, a total
  const csv = path.join(out, 'own-import.csv');
  fs.writeFileSync(csv, '﻿' + [
    'Element ID;Unique ID;Pour (m³);Status;Checked',
    `${pick[0][iId]};${pick[0][iU]};1,5;Done;yes`,
    `${pick[1][iId]};${pick[1][iU]};2;Done;no`,
    `${pick[2][iId]};${pick[2][iU]};;To do;yes`,
    `${pick[3][iId]};;;;no`,
    '777;nope;9;Done;yes',
    'Total;;3,5;;',
  ].join('\r\n') + '\r\n');
  await page.setInputFiles('#oi-input', csv);
  await page.waitForSelector('#own-import:not([hidden]) .oi-cols');
  assert.equal(await page.textContent('#oi-file'), 'own-import.csv');
  assert.equal(await page.textContent('#own-import .oi-sum'), '4 rows match elements. 1 row matches none. Empty cells leave values as they are.');
  const cols = () => page.$$eval('#own-import .oi-cols tbody tr', (trs) => trs.map((tr) => [
    tr.querySelector('th').textContent, tr.querySelector('.oi-into').value, tr.querySelector('.oi-kind')?.value ?? '', tr.querySelector('.n .oi-num').textContent]));
  assert.deepEqual(await cols(), [['Pour (m³)', 'new', 'number', '2'], ['Status', 'new', 'text', '3'], ['Checked', 'new', 'yesno', '4']]);
  assert.equal(await page.inputValue('#own-import tr[data-i="0"] .oi-name'), 'Pour');
  assert.equal(await page.inputValue('#own-import tr[data-i="0"] .oi-unit'), 'm³');
  await page.selectOption('#own-import tr[data-i="1"] .oi-kind', 'list');
  await page.selectOption('#own-import tr[data-i="2"] .oi-into', 'skip');
  assert.deepEqual((await cols()).map((c) => c.slice(1, 3)), [['new', 'number'], ['new', 'list'], ['skip', '']]);
  assert.equal(await page.textContent('#own-import [data-oi="go"]'), 'Import 5 values');
  await page.click('#own-import [data-oi="go"]');
  assert.equal(await page.textContent('#oi-note'), 'Imported 5 values into Pour, Status from own-import.csv. Undo');
  assert.deepEqual((await page.evaluate(() => window.viewer.ownDefs())).map((d) => [d.name, d.kind, d.unit ?? d.list?.join('|')]),
    [['Pour', 'number', 'm³'], ['Status', 'list', 'Done|To do']]);
  assert.deepEqual(await ownOf(page, pick.map(idOf)),
    [{ Pour: '1.5 m³', Status: 'Done' }, { Pour: '2 m³', Status: 'Done' }, { Status: 'To do' }, {}]);
  // the details panel's group has them now
  await page.click('#tb-filter');
  await page.fill('#f-search', String(idOf(pick[0])));
  await page.locator('#f-search').press('Enter');
  await page.click(`#f-list button[data-i="${all.findIndex((e) => e.id === idOf(pick[0]))}"]`);
  await page.waitForSelector('#panel:not([hidden])');
  assert.equal(await field(page, 'Pour').inputValue(), '1.5');

  // one Undo: values and both parameters; its note in the import
  await blur(page);
  await page.keyboard.press('Control+z');
  assert.equal(await page.textContent('#oi-note'), 'Undone: Imported 5 values into Pour, Status from own-import.csv.');
  assert.deepEqual(await page.evaluate(() => window.viewer.ownDefs()), []);
  await page.click('#own-import [data-oi="close"]');
  assert.ok(await page.isHidden('#own-import'));

  // a CSV dropped on the page: the import, not the files
  await page.evaluate((text) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], 'dropped.csv', { type: 'text/csv' }));
    window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, cancelable: true }));
  }, fs.readFileSync(csv, 'utf8'));
  await page.waitForSelector('#own-import:not([hidden]) .oi-cols');
  assert.equal(await page.textContent('#oi-file'), 'dropped.csv');
  assert.equal((await page.evaluate(() => window.viewer.models())).length, 1);
  assert.ok(await page.isHidden('#files'));
  // a table with no ID column
  fs.writeFileSync(path.join(out, 'own-noid.csv'), 'Name;Pour\nx;1\n');
  await page.setInputFiles('#oi-input', path.join(out, 'own-noid.csv'));
  await page.waitForSelector('#oi-body .own-note.error');
  assert.match(await page.textContent('#oi-body'), /The table needs an ID column: Element key, Unique ID \(or GlobalId\), or Element ID\./);
  assert.deepEqual(errors(), []);
  await page.close();

  // on a phone: the preview fits the screen
  const phone = await open({ viewport: { width: 375, height: 740 } });
  await phone.page.setInputFiles('#oi-input', csv);
  await phone.page.waitForSelector('#own-import:not([hidden]) .oi-cols');
  const box = await phone.page.locator('#own-import').boundingBox();
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 375 && box.y + box.height <= 740, JSON.stringify(box));
  assert.ok(await phone.page.$eval('#own-import .oi-name', (i) => parseFloat(getComputedStyle(i).fontSize) >= 16));
  assert.deepEqual(phone.errors(), []);
  await phone.page.close();
});

test('dates: a format for each date parameter, a day or only a month and year; typed any way, a calendar; Manage changes it; Set value and Colour by use it', async () => {
  const { page, errors } = await open();
  const [a, b] = await spots(page, 2);
  await clickAt(page, a);
  await page.waitForSelector('#panel:not([hidden])');
  // + Add: the format is offered for a date only
  await page.click('#panel .own [data-own-act="add"]');
  assert.ok(await page.isHidden('#panel .own-add [name="format"]'));
  await page.selectOption('#panel .own-add [name="kind"]', 'date');
  assert.deepEqual(await page.$$eval('#panel .own-add [name="format"] option', (l) => l.map((o) => o.textContent)),
    ['2026-12-10', '10.12.2026', '2026/12/10', '2026-12 (month)', '12.2026 (month)', '2026/12 (month)']);
  await page.fill('#panel .own-add [name="name"]', 'Poured in');
  await page.selectOption('#panel .own-add [name="format"]', 'mm.yyyy');
  await page.click('#panel .own-add [type="submit"]');
  await page.click('#panel .own [data-own-act="add"]');
  await page.fill('#panel .own-add [name="name"]', 'Checked on');
  await page.selectOption('#panel .own-add [name="kind"]', 'date');
  await page.selectOption('#panel .own-add [name="format"]', 'yyyy/mm/dd');
  await page.click('#panel .own-add [type="submit"]');
  assert.deepEqual((await page.evaluate(() => window.viewer.ownDefs())).map((d) => [d.name, d.format]), [['Poured in', 'mm.yyyy'], ['Checked on', 'yyyy/mm/dd']]);

  // a text field in the format: typed any of the ways
  assert.equal(await field(page, 'Poured in').getAttribute('type'), null);
  assert.equal(await field(page, 'Poured in').getAttribute('placeholder'), 'mm.yyyy');
  await typeIn(page, 'Poured in', '2026/12');
  assert.equal((await ownOf(page, [a.id]))[0]['Poured in'], '12.2026');
  assert.equal(await field(page, 'Poured in').inputValue(), '12.2026');
  await typeIn(page, 'Poured in', '10.1.2027');
  assert.equal((await ownOf(page, [a.id]))[0]['Poured in'], '01.2027', 'a day typed: its month');
  await typeIn(page, 'Checked on', '10.12.2026');
  assert.equal((await ownOf(page, [a.id]))[0]['Checked on'], '2026/12/10');
  await typeIn(page, 'Checked on', '12.2026');
  assert.match(await note(page), /Checked on: Give the day too, as in 2026\/12\/10\./);
  await field(page, 'Checked on').press('Escape');

  // the calendar: a month picker for a month, filled with the value; picking writes it in the format
  const pick = (name) => page.locator(`#panel .own tr[data-name="${name}"] .own-pick`);
  assert.equal(await pick('Poured in').getAttribute('type'), 'month');
  assert.equal(await pick('Checked on').getAttribute('type'), 'date');
  await page.click('#panel .own tr[data-name="Poured in"] .own-cal-b');
  assert.equal(await pick('Poured in').inputValue(), '2027-01');
  await pick('Poured in').evaluate((i) => { i.value = '2027-03'; i.dispatchEvent(new Event('change', { bubbles: true })); });
  assert.equal((await ownOf(page, [a.id]))[0]['Poured in'], '03.2027');
  assert.match(await note(page), /^Poured in = 03\.2027 on 1 element\. Undo$/);

  // Manage: the format; to a month the day goes (Undo brings it back); back to a day only with no values
  await page.click('#panel .own [data-own-act="manage"]');
  const fmt = (name) => `#panel .own-manage li[data-name="${name}"] .own-format`;
  assert.equal(await page.inputValue(fmt('Checked on')), 'yyyy/mm/dd');
  await page.selectOption(fmt('Checked on'), 'yyyy-mm');
  assert.equal(await note(page), 'Checked on written as 2026-12. The day was dropped from 1 value. Undo');
  assert.equal((await ownOf(page, [a.id]))[0]['Checked on'], '2026-12');
  await page.selectOption(fmt('Checked on'), 'dd.mm.yyyy');
  assert.equal(await note(page), 'Its value has no day: clear it first, or keep a month format.');
  assert.equal(await page.inputValue(fmt('Checked on')), 'yyyy-mm', 'left as it was');
  await blur(page);
  await page.keyboard.press('Control+z');
  assert.equal((await ownOf(page, [a.id]))[0]['Checked on'], '2026/12/10');
  assert.equal(await page.inputValue(fmt('Checked on')), 'yyyy/mm/dd');
  await page.click('#panel .own [data-own-act="done"]');

  // Set value in the filter: the same field and calendar
  await page.keyboard.press('Escape');
  await page.click('#tb-filter');
  await page.fill('#f-search', String(b.id));
  await page.locator('#f-search').press('Enter');
  await page.click('#f-set');
  await page.selectOption('#fs-param', 'Poured in');
  assert.equal(await page.getAttribute('#fs-in', 'placeholder'), 'mm.yyyy');
  assert.equal(await page.getAttribute('#f-set-form .own-pick', 'type'), 'month');
  await page.fill('#fs-in', '2026-11');
  await page.click('#fs-go');
  assert.equal(await page.textContent('#fs-note'), 'Poured in = 11.2026 on 1 element. Undo');
  await page.fill('#f-search', '');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');

  // Colour by: earliest to latest, in the format
  await page.click('#tb-colour');
  await page.fill('#c-field', 'Poured in');
  await page.locator('#c-field').press('Enter');
  const legend = await page.$$eval('#c-legend li', (l) => l.map((x) => x.textContent));
  assert.match(legend[0], /11\.2026/);
  assert.match(legend[1], /03\.2027/);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('own parameter rows have the row buttons on their name: Copy, Colour by, Filter on value (varies: has a value), Add to Quantities', async () => {
  const file = pageWithParams('own-acts.html', {
    version: 1, defs: [{ name: 'Status', kind: 'list', list: ['To do', 'Done'] }, { name: 'Pour', kind: 'number', unit: 'm³' }], values: {},
  });
  const { page, errors } = await open({ file });
  await page.evaluate(() => {
    window.__copied = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copied.push(t); } } });
  });
  const [a, b] = await spots(page, 2);
  await clickAt(page, a);
  await page.waitForSelector('#panel:not([hidden])');
  await typeIn(page, 'Status', 'Done');
  await typeIn(page, 'Pour', '2,5');
  const name = (n) => page.locator(`#panel .own tr[data-name="${n}"] th`);
  const act = async (n, a) => { await name(n).hover(); await name(n).locator(`[data-a="${a}"]`).click(); };
  // on the name, not over the field: typing leaves them hidden
  await field(page, 'Status').focus();
  assert.equal(await name('Status').locator('.acts').evaluate((x) => getComputedStyle(x).opacity), '0');
  await name('Status').hover();
  assert.deepEqual(await name('Status').locator('.acts button').evaluateAll((l) => l.map((x) => x.dataset.a)), ['copy', 'colour', 'filter', 'qto']);
  assert.equal(await name('Status').locator('.acts').evaluate((x) => getComputedStyle(x).opacity), '1');

  await act('Status', 'copy');
  assert.deepEqual(await page.evaluate(() => window.__copied), ['Done']);
  await act('Status', 'filter');
  assert.ok(await page.isVisible('#filter'));
  assert.deepEqual([await page.inputValue('#f-rules .rule .r-name'), await page.inputValue('#f-rules .rule .r-op'), await page.inputValue('#f-rules .rule .r-val')], ['Status', 'eq', 'Done']);
  assert.deepEqual((await els(page)).filter((e) => e.match).map((e) => e.id), [a.id]);
  await page.click('#f-clear');
  await act('Status', 'colour');
  assert.equal(await page.inputValue('#c-field'), 'Status');
  await act('Status', 'qto');
  await act('Pour', 'qto');
  const spec = (await page.evaluate(() => window.viewer.qto())).spec;
  assert.ok(spec.groupBy.includes('Status'), 'a list: Group by');
  assert.deepEqual(spec.columns.filter((c) => c.name === 'Pour'), [{ name: 'Pour', agg: 'sum' }], 'a number: a column');

  // two selected, the values differ: Filter on value finds the elements that have one
  await page.click('#c-close');   // the view as wide as when b was found
  await clickAt(page, b, 'Control');
  assert.equal(await field(page, 'Status').getAttribute('placeholder'), 'varies');
  await act('Status', 'filter');
  assert.equal(await page.inputValue('#f-rules .rule .r-op'), 'has');
  assert.deepEqual((await els(page)).filter((e) => e.match).map((e) => e.id), [a.id]);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('own parameters to another model: Export to Excel in Manage, with values or not; Import… shows a preview; one Undo', async () => {
  const src = pageWithParams('own-export.html', {
    version: 1, values: {},
    defs: [{ name: 'Status', kind: 'list', list: ['To do', 'Done'] }, { name: 'Pour', kind: 'number', unit: 'm³' }, { name: 'Poured in', kind: 'date', format: 'mm.yyyy' }],
  });
  const one = await open({ file: src });
  let page = one.page;
  const all = await els(page);
  const walls = all.filter((e) => e.category === 'Walls').map((e) => e.id).sort();
  // values on the walls: Set value from a filter
  await page.click('#tb-filter');
  await page.click('#f-add');
  await page.fill('#f-rules .rule .r-name', 'Category');
  await page.selectOption('#f-rules .rule .r-op', 'eq');
  await page.fill('#f-rules .rule .r-val', 'Walls');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-set');
  await page.fill('#fs-in', 'Done');
  await page.click('#fs-go');
  await page.click('#f-clear');
  await page.click('#f-close');
  // Manage: Export to Excel, the values or not
  const [a] = await spots(page, 1);
  await clickAt(page, a);
  await page.waitForSelector('#panel:not([hidden])');
  await page.click('#panel .own [data-own-act="manage"]');
  assert.equal(await page.textContent('#panel .own label.own-exp-v'), `with the values of ${walls.length} elements`);
  const exported = async (withValues) => {
    if (withValues) await page.check('#own-exp-values'); else await page.uncheck('#own-exp-values');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#panel .own [data-own-act="export"]')]);
    assert.equal(dl.suggestedFilename(), 'Sintetički model_Export_own parameters.xlsx');
    const f = path.join(out, `own-params-${withValues ? 'values' : 'defs'}.xlsx`);
    await dl.saveAs(f);
    return f;
  };
  const defsFile = await exported(false);
  assert.equal(await note(page), 'Exported 3 own parameters to Sintetički model_Export_own parameters.xlsx.');
  assert.deepEqual((await readXlsxBook(new Uint8Array(fs.readFileSync(defsFile)))).map((sh) => sh.name), ['Own parameters']);
  const valuesFile = await exported(true);
  assert.equal(await note(page), `Exported 3 own parameters and the values of ${walls.length} elements to Sintetički model_Export_own parameters.xlsx.`);
  const sheets = await readXlsxBook(new Uint8Array(fs.readFileSync(valuesFile)));
  assert.deepEqual(sheets.map((sh) => sh.name), ['Own parameters', 'Values']);
  assert.equal(sheets[1].rows.filter((r) => r[3] === 'Done').length, walls.length);
  assert.deepEqual(one.errors(), []);
  await page.close();

  // another page of the model, where Pour is text and Status is not there yet
  const two = await open({ file: pageWithParams('own-target.html', { version: 1, values: {}, defs: [{ name: 'Pour', kind: 'text' }] }) });
  page = two.page;
  await page.setInputFiles('#oi-input', valuesFile);
  await page.waitForSelector('#own-import:not([hidden]) .oi-params');
  assert.equal(await page.textContent('#own-import .oi-sum'), `3 own parameters in the file. Values: ${walls.length} rows match elements of this model.`);
  const rows = () => page.$$eval('#own-import .oi-params tbody tr', (trs) => trs.map((tr) => [
    tr.querySelector('th').textContent, tr.querySelector('.oi-kind').textContent, tr.querySelector('.oi-here').textContent,
    tr.querySelector('.oi-take').checked, tr.querySelector('.oi-take').disabled]));
  assert.deepEqual(await rows(), [
    ['Status', 'List of values, 2 values', 'New', true, false],
    ['Pour', 'Number, m³', 'Skipped: here it is Text', false, true],
    ['Poured in', 'Date, 12.2026', 'New', true, false],
  ]);
  assert.ok(await page.isChecked('#own-import .oi-values'));
  assert.equal(await page.textContent('#own-import [data-oi="go"]'), `Import 2 parameters and ${walls.length} values`);
  await page.uncheck('#own-import tr[data-i="2"] .oi-take');
  assert.equal(await page.textContent('#own-import [data-oi="go"]'), `Import 1 parameter and ${walls.length} values`);
  await page.click('#own-import [data-oi="go"]');
  assert.equal(await page.textContent('#oi-note'), `Imported 1 own parameter (Status) and ${walls.length} values from own-params-values.xlsx. Undo`);
  assert.deepEqual((await page.evaluate(() => window.viewer.ownDefs())).map((d) => d.name), ['Pour', 'Status']);
  assert.deepEqual((await els(page)).filter((e) => e.own.Status === 'Done').map((e) => e.id).sort(), walls);
  await blur(page);
  await page.keyboard.press('Control+z');
  assert.equal(await page.textContent('#oi-note'), `Undone: Imported 1 own parameter (Status) and ${walls.length} values from own-params-values.xlsx.`);
  assert.deepEqual((await page.evaluate(() => window.viewer.ownDefs())).map((d) => d.name), ['Pour']);
  await page.click('#own-import [data-oi="close"]');
  // definitions only: no values to take
  await page.setInputFiles('#oi-input', defsFile);
  await page.waitForSelector('#own-import:not([hidden]) .oi-params');
  assert.equal(await page.textContent('#own-import .oi-sum'), '3 own parameters in the file.');
  assert.equal(await page.locator('#own-import .oi-values').count(), 0);
  await page.click('#own-import [data-oi="go"]');
  assert.deepEqual((await page.evaluate(() => window.viewer.ownDefs())).map((d) => [d.name, d.format ?? '']), [['Pour', ''], ['Status', ''], ['Poured in', 'mm.yyyy']]);
  assert.deepEqual(two.errors(), []);
  await page.close();

  // on a phone: the preview fits
  const phone = await open({ viewport: { width: 375, height: 740 } });
  await phone.page.setInputFiles('#oi-input', valuesFile);
  await phone.page.waitForSelector('#own-import:not([hidden]) .oi-params');
  const box = await phone.page.locator('#own-import').boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 375 && box.y + box.height <= 740, JSON.stringify(box));
  await phone.page.close();
});
