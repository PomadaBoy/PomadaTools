// Save file and saved views in the page: nothing lost between one copy and the next, what is changed
// while it saves, what the files are called, views without a name, colours a view brings.
//   node build.mjs && node --test test/savefile-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pages, APP } from './boxes-page.mjs';
import { readBook } from '../src/ownimport.js';

const { dir, up, down, boxes, open, save } = pages('savefile');
before(up);
after(down);

const WALLS = [{ id: 1, name: 'slab', at: [0, 0, 0], size: [10, 2, 10] }, { id: 2, name: 'wall', at: [20, 0, 0], size: [1, 4, 10] }, { id: 3, name: 'col', at: [30, 0, 0], size: [1, 4, 1] }];
/** A block of a saved page, read. */
const block = (file, id) => JSON.parse(new RegExp(`<script id="${id}"[^>]*>([^<]*)</script>`).exec(fs.readFileSync(file, 'utf8'))?.[1] ?? 'null');

test('two versions beside each other, the older taken out: own values, hidden elements, areas and zones are there in the copy of the copy', async () => {
  const s = await open([boxes('Old', WALLS), boxes('New', WALLS)]), { page } = s;
  await s.card('files');
  await page.click('#fl-list li:nth-child(1) [data-a="remove"]');
  await s.clickAt([5, 2, 5]);
  await s.own('Pour', 'P7');
  await s.heights(1, 5);   // of the slab selected only
  await s.card('areas');
  await s.clickAt([20.5, 4, 5]);
  await page.click('#a-close');
  await page.keyboard.press('Escape');
  await s.clickAt([30.5, 4, 0.5]);
  await page.keyboard.press('h');
  await page.keyboard.press('h');
  const now = async (x) => { await x.settled(); return { key: (await x.page.evaluate(() => window.viewer.models()))[0].key, looks: await x.looks(), values: await x.values() }; };
  const was = await now(s);
  assert.equal(was.key, 'm2');
  assert.deepEqual(was.values['m2/u-1'], { Pour: 'P7' });
  assert.deepEqual(was.looks, { 'm2/u-2': 'shown', 'm2/u-3': 'hidden', 'm2/u-1~z1': 'shown', 'm2/u-1~': 'shown', 'm2/u-2#a1': 'shown' });
  let file = await save(page, 'copy1.html');
  await s.close();
  for (const n of [2, 3]) {
    const o = await open(null, { url: file });
    assert.deepEqual(await now(o), was, `copy ${n - 1}`);
    file = await save(o.page, `copy${n}.html`);
    await o.close();
  }
});

test('a plain export saved and opened is as the exporter wrote it: no files\' block, its entry m1', async () => {
  const s = await open([boxes('Plain', WALLS)]);
  const file = await save(s.page, 'plain-copy.html');
  await s.close();
  assert.equal(block(file, 'pb-models'), null);
  const o = await open(null, { url: file });
  assert.equal((await o.page.evaluate(() => window.viewer.models()))[0].key, 'm1');
  await o.close();
});

test('what is changed while the file is written is not in it, and the page says so and asks before closing', async () => {
  const s = await open([boxes('Slow', WALLS)], { picker: true }), { page } = s;
  await page.evaluate(() => {
    window.showSaveFilePicker = async () => ({ createWritable: async () => ({
      write: async (b) => { window.written = await b.text(); await new Promise((r) => { window.finish = r; }); if (window.fails) throw new Error('disk full'); }, close: async () => {},
    }) });
  });
  const asks = () => page.evaluate(() => { const ev = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(ev); return ev.defaultPrevented; });
  const view = async (name) => { await s.card('views'); await page.fill('#v-name', name); await page.press('#v-name', 'Enter'); };
  const start = async () => { await page.evaluate(() => { window.finish = null; }); await page.click('#tb-save'); await page.waitForFunction(() => window.finish); };
  await view('before');
  await start();
  assert.equal(await asks(), true, 'still writing');
  await view('meanwhile');
  await page.evaluate(() => window.finish());
  await page.waitForFunction(() => !document.querySelector('#tb-save').disabled);
  const names = () => page.evaluate(() => JSON.parse(/<script id="rte-views"[^>]*>([^<]*)</.exec(window.written)[1]).views.map((v) => v.name));
  assert.deepEqual(await names(), ['before']);
  assert.match(await page.textContent('#v-note'), /not in the file yet/);
  assert.equal(await asks(), true);
  // saved again: now it is
  await start();
  await page.evaluate(() => window.finish());
  await page.waitForFunction(() => /^Saved at/.test(document.querySelector('#v-note').textContent));
  assert.deepEqual([await names(), await asks()], [['before', 'meanwhile'], false]);
  // one that could not be written: what was unsaved is so still
  await view('third');
  await page.evaluate(() => { window.fails = true; });
  await start();
  await page.evaluate(() => window.finish());
  await page.waitForFunction(() => /Could not save the file: disk full/.test(document.querySelector('#v-note').textContent));
  assert.equal(await asks(), true);
  await s.close();
});

test('saved while the zones are being cut: the values on parts are in the file', async () => {
  const many = Array.from({ length: 6000 }, (_, i) => ({ id: i + 1, name: `b${i % 5}`, at: [(i % 100) * 3, 0, Math.floor(i / 100) * 3], size: [2, 3, 2] }));
  const s = await open([boxes('Many', many)]), { page } = s;
  await s.heights(1, 5);
  await s.look([0, 0, 0], [2, 3, 2]);
  await s.clickAt([1, 3, 1]);
  assert.equal(await page.evaluate(() => window.viewer.parts().find((p) => p.selected)?.key), 'm1/u-1~z1');
  await s.own('Pour', 'P1');
  await s.card('zones');
  await page.click('#z-list [data-za="remove"]');
  await s.settled();
  // back by Undo, and saved at once
  await page.click('#z-note button');
  await page.waitForSelector('#z-busy:not([hidden])');
  const file = await save(page, 'cutting.html');
  assert.deepEqual(block(file, 'pb-params').values, { 'm1/u-1~z1': { Pour: 'P1' } });
  await s.close();
});

test('Quantities\' Excel after Replace, and the files saved, are called by the version there is; a PB Viewer copy never proposes its own name', async () => {
  const a = boxes('Bridge A', WALLS, { view: 'Export A', exportedAt: '2026-11-01 09:00' }), b = boxes('Bridge B', WALLS, { view: 'Export B', exportedAt: '2026-12-20 15:00' });
  const copy = path.join(dir, 'PB Viewer.html');
  fs.copyFileSync(APP, copy);
  const s = await open([a], { url: copy }), { page } = s;
  await s.card('files');
  const [pick] = await Promise.all([page.waitForEvent('filechooser'), page.click('#fl-list [data-a="replace"]')]);
  await pick.setFiles(b);
  await page.waitForFunction(() => window.viewer.models()[0].name === 'Bridge B');
  await page.click('#tb-qto');
  const [xl] = await Promise.all([page.waitForEvent('download'), page.click('#q-xlsx')]);
  assert.equal(xl.suggestedFilename(), 'Bridge B_Export B_quantities.xlsx');
  const p = path.join(dir, 'q.xlsx');
  await xl.saveAs(p);
  const [{ rows }] = await readBook('q.xlsx', new Uint8Array(fs.readFileSync(p)));
  assert.deepEqual(rows.slice(0, 4), [['Quantities – Bridge B'], ['Model', 'Bridge B'], ['Revit view', 'Export B'], ['Exported from Revit', '2026-12-20 15:00']]);
  // two files: each with its own view and date
  await page.setInputFiles('#fl-input', a);
  await page.waitForFunction(() => window.viewer.models().length === 2);
  const [two] = await Promise.all([page.waitForEvent('download'), page.click('#q-xlsx')]);
  await two.saveAs(p);
  const [q] = await readBook('q.xlsx', new Uint8Array(fs.readFileSync(p)));
  assert.deepEqual(q.rows.slice(1, 4), [['Models', 'Bridge B, Bridge A'], ['Revit view', 'Bridge B: Export B; Bridge A: Export A'], ['Exported from Revit', 'Bridge B: 2026-12-20 15:00; Bridge A: 2026-11-01 09:00']]);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#tb-save')]);
  assert.equal(dl.suggestedFilename(), 'Bridge B_Export B.html');
  await s.close();
});

test('a view saved without a name never takes another\'s place', async () => {
  const s = await open([boxes('Views', WALLS)]), { page } = s;
  const names = () => page.evaluate(() => window.viewer.views().map((v) => v.name));
  await s.card('views');
  for (let i = 0; i < 3; i++) await page.click('#v-add button[type="submit"]');
  await page.click('#v-list li[data-i="0"] [data-a="remove"]');
  assert.deepEqual(await names(), ['View 2', 'View 3']);
  await page.click('#v-add button[type="submit"]');
  assert.deepEqual(await names(), ['View 2', 'View 3', 'View 4']);
  // typed on purpose, a name there is replaced as before
  await page.fill('#v-name', 'View 3');
  await page.press('#v-name', 'Enter');
  assert.deepEqual(await names(), ['View 2', 'View 3', 'View 4']);
  await s.close();
});

test('an older view shows the colours it was saved with; those picked since stay kept', async () => {
  const s = await open([boxes('Colours', ['Walls', 'Floors', 'Roofs'].map((category, i) => ({ id: i + 1, name: category, category, at: [i * 6, 0, 0], size: [4, 4, 4] })))]), { page } = s;
  const picked = () => page.evaluate(() => window.viewer.state().colour.picked), kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('rte-colours') ?? '{}').Category ?? {});
  const pick = async (label, n) => {
    await s.card('colour');
    await page.locator('#c-legend li', { hasText: label }).locator('button[data-colour]').click();
    await page.click(`#cp-grid button:nth-child(${n})`);
  };
  await s.card('colour');
  await page.click('#c-quick [data-field="Category"]');
  await s.card('views');
  await page.fill('#v-name', 'before');
  await page.press('#v-name', 'Enter');
  await pick('Walls', 3);
  await pick('Floors', 20);
  const mine = await picked();
  assert.deepEqual(Object.keys(mine).sort(), ['Floors', 'Walls']);
  await s.card('views');
  await page.click('#v-list [data-a="go"]');
  assert.deepEqual([await picked(), await kept()], [{}, mine]);
  await pick('Roofs', 33);
  assert.deepEqual([Object.keys(await picked()), Object.keys(await kept()).sort()], [['Roofs'], ['Floors', 'Roofs', 'Walls']]);
  await page.click('#c-quick [data-field="Category"]');
  assert.deepEqual(Object.keys(await picked()).sort(), ['Floors', 'Roofs', 'Walls'], 'the parameter chosen again: as picked');
  await s.close();
});

test('a saved page opened inside PB Viewer says what stays behind in it; files of one name are told apart; a clash check keeps to its file', async () => {
  const pipes = boxes('Pipes', [{ id: 9, name: 'pipe', category: 'Pipes', at: [-2, 1, 4], size: [18, 0.2, 0.2] }]), other = boxes('Terrain', [{ id: 9, name: 'soil', category: 'Topography', at: [0, 0, 0], size: [40, 0.5, 10] }]);
  const s = await open([boxes('Bridge', WALLS), pipes]), { page } = s;
  await s.card('clashes');
  await page.click('#cl-go');
  await page.waitForFunction(() => window.viewer.clashes().checks[0]?.run);
  if (!await page.locator('.cl-go').count()) await page.locator('.cl-gh').first().click();
  await page.locator('.cl-go').first().click();
  await page.selectOption('.cl-more [data-set]', 'accepted');
  await page.keyboard.press('Escape');
  await s.heights(1, 5);
  await s.card('files');
  await page.click('#fl-list li:nth-child(2) [data-a="remove"]');
  const file = await save(page, 'checked.html');
  await s.close();

  // opened by itself, with another file added: the check is still about the pipes
  const o = await open(null, { url: file });
  await o.card('files');
  await o.page.setInputFiles('#fl-input', other);
  await o.page.waitForFunction(() => window.viewer.models().length === 2);
  assert.deepEqual(await o.page.evaluate(() => window.viewer.models().map((m) => [m.key, m.name])), [['m1', 'Bridge'], ['m3', 'Terrain']]);
  const check = await o.page.evaluate(() => window.viewer.clashes().checks[0]);
  assert.deepEqual([check.name, check.counts.accepted], ['Bridge × Pipes', 1]);
  await o.card('clashes');
  assert.match(await o.page.textContent('#cl-old'), /^Not in the scene: Pipes/);
  await o.close();

  // opened from the start screen, or added: its file comes in, the rest is said
  const i = await open([file]);
  assert.match(await i.page.textContent('#fl-note'), /^checked\.html also has 1 zone and 1 clash check: only its files came in here\. To work with the rest, open that file by itself/);
  await i.page.setInputFiles('#fl-input', file);
  await i.page.waitForFunction(() => window.viewer.models().length === 2);
  assert.match(await i.page.textContent('#fl-note'), /^Added “checked \(2\)”\. checked\.html also has 1 zone and 1 clash check/);
  // the two of one name: a row each, and a tick each
  assert.deepEqual(await i.table(['File'], ['Volume (m³)']), [['checked', 244], ['checked (2)', 244], ['Total', 488]]);
  await i.card('filter');
  await i.page.click('#f-facets [data-facet="file"] summary');
  await i.page.uncheck('#f-facets [data-facet="file"] input[value="checked (2)"]');
  assert.deepEqual(await i.rows(), [['checked', 244], ['Total', 244]]);
  await i.close();
});
