// The model tree: how it is built (tree.js), and the Tree tab in the page with an export and an IFC.
//   dotnet test ../tests/RevitThreeExport.Tests && node --test test/tree.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { buildTree, indexTree, pathTo, firstOpen, NO_LEVEL, OUTSIDE } from '../src/tree.js';
import { sampleIfc } from './ifc-sample.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', '..', 'tests', 'out');
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

// ---------- building it ----------
/** Element records as the viewer keeps them: d (the glTF extras), the file, the box's bottom. */
function file(key, name, info, list) {
  const rec = { key, name, info, first: 0, count: list.length };
  return { rec, els: list.map(([d, bottom = 0]) => ({ d, key: `${key}/${d.linkInstanceId ? `L${d.linkInstanceId}/` : ''}${d.id}`, model: rec, box0: { min: { y: bottom } } })) };
}
const flat = (tree) => {
  const rows = [];
  const walk = (nodes, lv) => nodes.forEach((n) => { rows.push(`${'  '.repeat(lv)}${n.label}${n.sub ? ` [${n.sub}]` : ''} ${n.els.length}`); walk(n.kids, lv + 1); });
  walk(tree, 0);
  return rows;
};

test('tree: an export by level, lowest first whatever the names, then category; no level last', () => {
  const { rec, els } = file('m1', 'House', {}, [
    [{ id: 11, category: 'Walls', type: 'W 20', level: 'Prvi sprat' }, 3],
    [{ id: 12, category: 'Walls', type: 'W 10', level: 'Prvi sprat' }, 3],
    [{ id: 13, category: 'Floors', type: 'F', level: 'Prvi sprat' }, 2.8],
    [{ id: 21, category: 'Walls', type: 'W 20', level: 'Nula' }, 0],
    [{ id: 22, category: 'Walls', type: 'W 20', level: 'Nula' }, -0.5],
    [{ id: 30, category: 'Generic Models', family: 'Box', level: null }, 1],
    [{ id: 40, category: 'Roofs', type: 'R', level: 'Krov' }, 6],
  ]);
  const tree = buildTree([rec], els);
  assert.deepEqual(flat(tree), [
    'House 7',
    '  Nula 2', '    Walls 2', '      W 20 [21] 1', '      W 20 [22] 1',
    '  Prvi sprat 3', '    Floors 1', '      F [13] 1', '    Walls 2', '      W 10 [12] 1', '      W 20 [11] 1',
    '  Krov 1', '    Roofs 1', '      R [40] 1',
    `  ${NO_LEVEL} 1`, '    Generic Models 1', '      Box [30] 1',
  ]);
  // keys are stable, and the first look opens only the file (it has several levels)
  assert.deepEqual(firstOpen(tree), ['f:m1']);
  const idx = indexTree(tree);
  const wall = idx.ofElement.get(els[0]);
  assert.equal(wall.key, 'e:m1/11');
  assert.deepEqual(pathTo(idx, wall), ['f:m1', 'l:m1:Prvi sprat', 'l:m1:Prvi sprat/Walls']);
});

test('tree: the same ID in the model and in a link placed twice: a row each', () => {
  const d = (link) => ({ id: 7, category: 'Walls', type: 'W', level: 'Nula', ...(link ? { link: 'A', linkInstanceId: link } : {}) });
  const { rec, els } = file('m1', 'House', {}, [[d()], [d(901)], [d(902)]]);
  const idx = indexTree(buildTree([rec], els));
  assert.deepEqual(els.map((e) => idx.ofElement.get(e).key), ['e:m1/7', 'e:m1/L901/7', 'e:m1/L902/7']);
  for (const e of els) assert.equal(idx.byKey.get(idx.ofElement.get(e).key).e, e, 'its row is its own');
});

test('tree: an IFC by its spatial structure; assemblies and elements with parts keep them; the rest apart', () => {
  // project 1 > site 2 > building 3 > storeys 4, 5; storey 4 holds wall 10 (with parts 11, 12), a
  // curtain wall 20 (no shape: plates 21, 22) and a space 30; storey 5 holds a beam 40. Column 50
  // is in no storey.
  const spatial = {
    roots: [1],
    nodes: {
      1: ['IfcProject', 'P', [2], []], 2: ['IfcSite', 'Site', [3], []], 3: ['IfcBuilding', '', [4, 5], []],
      4: ['IfcBuildingStorey', 'Ground', [20], [10, 30]], 5: ['IfcBuildingStorey', 'First', [], [40]],
      10: ['IfcWall', 'W', [], [11, 12]], 20: ['IfcCurtainWall', 'CW 1', [], [21, 22]],
    },
  };
  const { rec, els } = file('m2', 'bridge.ifc', { spatial }, [
    [{ id: 10, category: 'IfcWall', name: 'Wall' }], [{ id: 11, category: 'IfcBuildingElementPart', name: 'Part b' }],
    [{ id: 12, category: 'IfcBuildingElementPart', name: 'Part a' }], [{ id: 21, category: 'IfcPlate', name: 'Panel' }],
    [{ id: 22, category: 'IfcMember', type: 'Mullion' }], [{ id: 30, category: 'IfcSpace', name: 'Room 1' }],
    [{ id: 40, category: 'IfcBeam' }], [{ id: 50, category: 'IfcColumn', name: 'C1' }],
  ]);
  const tree = buildTree([rec], els);
  assert.deepEqual(flat(tree), [
    'bridge.ifc 8',
    '  P [IfcProject] 7', '    Site [IfcSite] 7', '      IfcBuilding 7',
    '        Ground [IfcBuildingStorey] 6',
    '          IfcCurtainWall 2', '            CW 1 [IfcCurtainWall] 2', '              Mullion 1', '              Panel 1',
    '          IfcSpace 1', '            Room 1 1',
    '          IfcWall 3', '            Wall 3', '              Part a 1', '              Part b 1',
    '        First [IfcBuildingStorey] 1', '          IfcBeam 1', '            IfcBeam #40 1',
    `  ${OUTSIDE} 1`, '    IfcColumn 1', '      C1 1',
  ]);
  // opened at first down to where it branches: file > project > site > building
  assert.deepEqual(firstOpen(tree), ['f:m2', 's:m2:1', 's:m2:2', 's:m2:3']);
  const idx = indexTree(tree);
  assert.deepEqual(pathTo(idx, idx.ofElement.get(els[2])), ['f:m2', 's:m2:1', 's:m2:2', 's:m2:3', 's:m2:4', 's:m2:4/IfcWall', 'e:m2/10']);
  // a file whose structure loops does not hang
  const loop = file('m3', 'loop.ifc', { spatial: { roots: [1], nodes: { 1: ['IfcProject', 'P', [2], []], 2: ['IfcSite', 'S', [1], [7]] } } }, [[{ id: 7, category: 'IfcWall' }]]);
  assert.equal(buildTree([loop.rec], loop.els)[0].els.length, 1);
});

// ---------- in the page ----------
let browser;
before(async () => { browser = await chromium.launch({ args }); });
after(async () => { await browser?.close(); });

async function open() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(path.join(out, 'synthetic.html')).href);
  assert.equal(await page.evaluate(() => window.viewer.ready), true);
  await page.waitForSelector('#status', { state: 'hidden' });
  return { page, errors: () => errors.filter((e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e)) };
}
const row = (key) => `#tree li[data-k="${key}"]`;
const state = (page) => page.evaluate(() => window.viewer.state());

test('Tree tab: levels lowest first, ticks hide by hand (Undo brings them back), a file\'s tick is its eye, isolate a branch', async () => {
  // this test file's own copy: test files run side by side, and one writing the file while another read it broke the read
  const ifcFile = path.join(out, 'tree', 'sample.ifc');
  fs.mkdirSync(path.dirname(ifcFile), { recursive: true });
  fs.writeFileSync(ifcFile, sampleIfc());
  const { page, errors } = await open();
  await page.click('#tb-files');
  await page.click('#fl-tab-tree');
  assert.ok(await page.isHidden('#fl-list'));
  // the export's levels in height order (their names do not sort that way)
  const levels = await page.$$eval('#tree li[data-k^="l:m1:"]', (lis) => lis.map((li) => li.querySelector('.t-l').textContent));
  assert.deepEqual(levels, ['Nula', 'Prvi sprat', 'Drugi sprat', 'Treći sprat']);

  // add the IFC: its structure opens down to the storey
  await page.setInputFiles('#fl-input', ifcFile);
  await page.waitForFunction(() => window.viewer.models().length === 2, null, { timeout: 60000 });
  await page.waitForSelector(row('s:m2:36/IfcBeam'));
  const t = await page.evaluate(() => window.viewer.tree());
  assert.deepEqual(t.filter((n) => n.key.startsWith('s:m2')).map((n) => [n.label, n.count, n.open]),
    [['Sample project', 4, true], ['Site', 4, true], ['Building', 4, true], ['Level 1', 4, true], ['IfcBeam', 2, false], ['IfcColumn', 1, false], ['IfcWall', 1, false]]);

  // untick a level: its elements are hidden by hand; Undo brings them back
  const nula = t.find((n) => n.key === 'l:m1:Nula').count;
  await page.uncheck(`${row('l:m1:Nula')} input`);
  assert.equal((await state(page)).hidden, nula);
  assert.ok(await page.$eval(row('l:m1:Nula'), (li) => li.classList.contains('off')));
  assert.equal(await page.$eval(`${row('f:m1')} input`, (cb) => cb.indeterminate), true, 'the file: some hidden');
  await page.click('#vis-undo');
  assert.equal((await state(page)).hidden, 0);
  assert.equal(await page.$eval(`${row('l:m1:Nula')} input`, (cb) => cb.checked), true);

  // a file's tick hides the file, as its eye in Files does
  await page.uncheck(`${row('f:m2')} input`);
  assert.deepEqual((await page.evaluate(() => window.viewer.elements())).filter((e) => e.model === 'm2').map((e) => e.shown), [false, false, false, false]);
  assert.equal(await page.$eval(`${row('s:m2:36')} input`, (cb) => cb.disabled), true);
  await page.click('#fl-tab-files');
  assert.equal(await page.getAttribute('#fl-list li[data-key="m2"] [data-a="eye"]', 'aria-pressed'), 'false');
  await page.click('#fl-list li[data-key="m2"] [data-a="eye"]');
  await page.click('#fl-tab-tree');
  assert.equal(await page.$eval(`${row('f:m2')} input`, (cb) => cb.checked), true);

  // isolate a branch: only the two beams
  await page.hover(row('s:m2:36/IfcBeam'));
  await page.click(`${row('s:m2:36/IfcBeam')} [data-a="isolate"]`);
  assert.equal((await state(page)).isolated, 2);
  const shown = (await page.evaluate(() => window.viewer.elements())).filter((e) => e.shown && !e.ghost);
  assert.deepEqual(shown.map((e) => e.category), ['IfcBeam', 'IfcBeam']);
  assert.equal(await page.$eval(`${row('f:m1')} input`, (cb) => cb.checked), false, 'the export is isolated away');
  await page.click('#vis-all');
  assert.equal((await state(page)).isolated, null);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Tree tab: picking in the model opens the branch; picking in the tree inspects; arrows move', async () => {
  const { page, errors } = await open();
  await page.click('#tb-files');
  await page.click('#fl-tab-tree');
  assert.deepEqual(await page.$$eval('#tree li', (lis) => lis.length), 5, 'the file and its four levels');

  // click a roof in the model: its level and category open, its row is marked
  const roof = (await page.evaluate(() => window.viewer.elements())).find((e) => e.category === 'Roofs');
  await page.mouse.click(...await page.evaluate((id) => window.viewer.screenPoint(id), roof.id));
  await page.waitForSelector('#panel:not([hidden])');
  const picked = (await state(page)).selected;
  const cur = await page.$eval('#tree li[aria-current="true"]', (li) => li.dataset.k);
  const e = (await page.evaluate(() => window.viewer.elements())).find((x) => x.id === picked);
  assert.equal(cur, `e:${e.key}`);
  const branch = (await page.evaluate(() => window.viewer.tree())).filter((n) => n.open).map((n) => n.key);
  assert.ok(branch.some((k) => k.endsWith(`/${e.category}`)), `${e.category} opened: ${branch}`);

  // pick another element from the tree: it is inspected
  const other = await page.$eval('#tree li.t-element:not([aria-current]) .t-name', (b) => { b.click(); return b.closest('li').dataset.k; });
  await page.waitForFunction((k) => document.querySelector('#tree li[aria-current="true"]')?.dataset.k === k, other);
  const keyOf = new Map((await page.evaluate(() => window.viewer.elements())).map((x) => [x.id, `e:${x.key}`]));
  assert.equal(keyOf.get((await state(page)).selected), other);
  assert.match(await page.textContent('#panel'), new RegExp(String((await state(page)).selected)));
  // Ctrl+click a row adds its element, Shift+click takes one out; every selected row is marked
  const third = await page.$eval('#tree li.t-element:not([aria-current])', (li) => li.dataset.k);
  await page.click(`${row(third)} .t-name`, { modifiers: ['Control'] });
  assert.deepEqual((await state(page)).selection.map((id) => keyOf.get(id)), [other, third]);
  assert.deepEqual(await page.$$eval('#tree li[aria-current="true"]', (l) => l.map((li) => li.dataset.k).sort()), [other, third].sort());
  await page.click(`${row(other)} .t-name`, { modifiers: ['Shift'] });
  assert.deepEqual((await state(page)).selection.map((id) => keyOf.get(id)), [third]);

  // keys: down to the next row, left closes, right opens
  await page.focus(`${row('f:m1')} .t-name`);
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement.closest('li').dataset.k), 'l:m1:Nula');
  await page.keyboard.press('ArrowRight');
  assert.ok((await page.evaluate(() => window.viewer.tree())).find((n) => n.key === 'l:m1:Nula').open);
  assert.equal(await page.evaluate(() => document.activeElement.closest('li').dataset.k), 'l:m1:Nula', 'focus stays on the row');
  await page.keyboard.press('ArrowLeft');
  assert.equal((await page.evaluate(() => window.viewer.tree())).find((n) => n.key === 'l:m1:Nula').open, false);
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.evaluate(() => document.activeElement.closest('li').dataset.k), 'f:m1', 'left again: up to the file');
  assert.deepEqual(errors(), []);
  await page.close();
});
