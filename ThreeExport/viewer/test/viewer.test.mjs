// Opens the packaged synthetic model (tests/out/synthetic.html, written by the C#
// tests) in headless Chromium from file://, as a user double-clicking the file would.
//   dotnet test ../tests/RevitThreeExport.Tests && node --test test/viewer.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium, devices } from 'playwright';
import { emptyFilter, matches, searchText } from '../src/filter.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', '..', 'tests', 'out');
const html = path.join(out, 'synthetic.html');
const stats = JSON.parse(fs.readFileSync(path.join(out, 'synthetic.stats.json'), 'utf8'));
// software WebGL in headless Chromium
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

// element metadata straight from the .glb, to compute expected filter results
const glb = fs.readFileSync(path.join(out, 'synthetic.glb'));
const gltf = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
const data = gltf.nodes.filter((n) => n.extras?.id && n.extras?.category).map((n) => n.extras);
const expectIds = (state) => data.filter((d) => matches({ d, text: searchText(d) }, state)).map((d) => d.id).sort();
const ruleState = (...rules) => ({ ...emptyFilter(), rules: rules.map(([name, op, value = '']) => ({ name, op, value })) });

let browser;
before(async () => { browser = await chromium.launch({ args }); });
after(async () => { await browser?.close(); });

async function open({ viewport = { width: 1280, height: 800 }, reducedMotion = 'reduce', init, file = html } = {}) {
  const page = await browser.newPage({ viewport, reducedMotion, acceptDownloads: true });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  if (init) await page.addInitScript(init);
  // the offline file must not need the network (fonts may fail; they fall back)
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(file).href);
  assert.equal(await page.evaluate(() => window.viewer.ready), true);
  await page.waitForSelector('#status', { state: 'hidden' });
  const fontErrors = (e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e);
  return { page, errors: () => errors.filter(fontErrors) };
}

const els = (page) => page.evaluate(() => window.viewer.elements());
const count = async (page) => {
  const t = await page.textContent('#f-count');
  const m = t.match(/^(\d+) of (\d+)/) ?? t.match(/^(\d+) elements/);
  return Number(m[1]);
};
const matchIds = async (page) => (await els(page)).filter((e) => e.match).map((e) => e.id).sort();

async function setRule(page, name, op, value = '') {
  if (!(await page.locator('#f-rules .rule').count())) await page.click('#f-add');
  await page.fill('#f-rules .rule .r-name', name);
  await page.selectOption('#f-rules .rule .r-op', op);
  if (await page.locator('#f-rules .rule .r-val').isEnabled()) await page.fill('#f-rules .rule .r-val', value);
  await page.locator('#f-search').press('Enter');   // apply now instead of after the typing pause
}

test('loads the gzip+base64 model with no console errors', async () => {
  const { page, errors } = await open({ reducedMotion: 'no-preference' });
  assert.deepEqual(errors(), []);
  assert.equal(await page.textContent('#doc-title'), 'Sintetički model');
  const cats = await page.textContent('#doc-cats');
  assert.match(cats, new RegExp(`^${stats.elements} elements: `));
  for (const [c, n] of Object.entries(stats.perCategory)) assert.ok(cats.includes(`${c} ${n}`), `${c} ${n} in "${cats}"`);
  assert.match(await page.textContent('#doc-meta'), /Revit view "Export" · exported 2026-11-24 12:00/);
  assert.equal(await count(page), stats.elements);
  await page.close();
});

test('clicking an element opens the inspect panel, Esc closes it', async () => {
  const { page, errors } = await open();
  // a click before the first frame is drawn (0.2 s after the page opens) finds nothing: no one is that quick
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const box = await page.locator('#viewport canvas').boundingBox();
  // the camera is fitted on the building, so the middle of the canvas hits it
  await page.mouse.click(box.x + box.width * 0.42, box.y + box.height / 2);
  await page.waitForSelector('#panel:not([hidden])', { timeout: 5000 });
  const chip = await page.textContent('#panel .chip');
  assert.ok(Object.keys(stats.perCategory).includes(chip), `category chip "${chip}"`);
  assert.match(await page.textContent('#panel .idrow code'), /^\d+$/);
  assert.ok(await page.locator('#panel .mats li').count() >= 1);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#panel', { state: 'hidden' });
  assert.deepEqual(errors(), []);
  await page.close();
});

test('explode moves elements in each mode and Reset restores the exact original positions', async () => {
  const { page, errors } = await open();
  await page.click('#tb-explode');
  const original = await els(page);
  for (const e of original) assert.deepEqual(e.position, e.original);

  for (const mode of ['centre', 'vertical', 'category']) {
    await page.click(`#explode-mode [data-mode="${mode}"]`);
    await page.fill('#explode-amount', '100');
    assert.equal(await page.textContent('#explode-value'), '100%');
    const moved = await els(page);
    const offsets = moved.map((e) => e.position.map((v, k) => v - e.original[k]));
    assert.ok(offsets.some((o) => Math.hypot(...o) > 1), `${mode}: something moved`);
    if (mode !== 'centre') {
      assert.ok(offsets.every((o) => Math.abs(o[0]) < 1e-9 && Math.abs(o[2]) < 1e-9), `${mode}: Y only`);
      assert.ok(offsets.every((o) => o[1] >= -1e-9), `${mode}: never down`);
    }
    if (mode === 'category') {
      const byCat = new Map();
      moved.forEach((e, i) => { (byCat.get(e.category) ?? byCat.set(e.category, new Set()).get(e.category)).add(offsets[i][1].toFixed(6)); });
      for (const [c, ys] of byCat) assert.equal(ys.size, 1, `${c} moves as one group`);
    }
    await page.click('#explode-reset');
    assert.equal(await page.inputValue('#explode-amount'), '0');
    const back = await els(page);
    back.forEach((e, i) => assert.deepEqual(e.position, original[i].original, `${mode}: element ${e.id} back exactly`));
  }
  assert.deepEqual(errors(), []);
  await page.close();
});

test('explode animates and still ends exactly on the original positions', async () => {
  const { page } = await open({ reducedMotion: 'no-preference' });
  await page.click('#tb-explode');
  await page.fill('#explode-amount', '80');
  assert.equal((await page.evaluate(() => window.viewer.state())).explode.animating, true);
  await page.waitForFunction(() => !window.viewer.state().explode.animating);
  assert.ok((await els(page)).some((e) => e.position.some((v, k) => Math.abs(v - e.original[k]) > 1)));
  await page.click('#explode-reset');
  await page.waitForFunction(() => !window.viewer.state().explode.animating);
  for (const e of await els(page)) assert.deepEqual(e.position, e.original);
  await page.close();
});

test('picking and fit keep working while exploded', async () => {
  const { page } = await open();
  await page.click('#tb-explode');
  await page.click('#explode-mode [data-mode="vertical"]');
  await page.fill('#explode-amount', '100');
  await page.click('#fit');
  // every element is inside the canvas after fitting the exploded model
  const box = await page.locator('#viewport canvas').boundingBox();
  for (const e of await els(page)) {
    const [x, y] = await page.evaluate((id) => window.viewer.screenPoint(id), e.id);
    assert.ok(x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height, `element ${e.id} in view`);
  }
  // the roof slabs rise the most: click one where it is now
  const roof = (await els(page)).find((e) => e.category === 'Roofs');
  const [x, y] = await page.evaluate((id) => window.viewer.screenPoint(id), roof.id);
  await page.mouse.click(x, y);
  await page.waitForSelector('#panel:not([hidden])');
  assert.equal(await page.textContent('#panel .chip'), 'Roofs');
  await page.close();
});

test('every filter operator, including numbers in "8.53 m³" and "1,5"', async () => {
  const { page, errors } = await open();
  await page.click('#tb-filter');
  const cases = [
    ['Dilatacija', 'eq', 'novi most'], ['Dilatacija', 'ne', 'Novi most'],
    ['Type', 'contains', 'kulir'], ['Type', 'ncontains', 'Ploča'], ['Type', 'begins', 'zid'],
    ['Volume', 'gt', '8'], ['Volume', 'ge', '8.53'], ['Volume', 'lt', '0,8'], ['Volume', 'le', '0.72'],
    ['Volume', 'eq', '8.53'], ['Faktor', 'gt', '1,5'], ['Faktor', 'eq', '1.5'], ['Faktor', 'le', '2'],
    ['Width', 'lt', '0.3'], ['Mark', 'has'], ['Comments', 'hasnot'], ['volume', 'gt', '20'],
    ['Element ID', 'eq', '843064'], ['Level', 'eq', 'Nula'], ['Material', 'contains', 'čelik'],
  ];
  for (const [name, op, value] of cases) {
    await setRule(page, name, op, value);
    const expected = expectIds(ruleState([name.toLowerCase() === 'volume' ? 'Volume' : name, op, value]));
    assert.ok(expected.length > 0 && expected.length < data.length, `${name} ${op} ${value} should be a real test (${expected.length})`);
    assert.equal(await count(page), expected.length, `${name} ${op} ${value}`);
    assert.deepEqual(await matchIds(page), expected, `${name} ${op} ${value}`);
  }
  // the checklist element: Volume 8.53 m³ (display string) matches numerically
  await setRule(page, 'Volume', 'ge', '8.53');
  assert.ok((await matchIds(page)).includes(843064));
  await setRule(page, 'Volume', 'gt', '8.53');
  assert.ok(!(await matchIds(page)).includes(843064));
  assert.deepEqual(errors(), []);
  await page.close();
});

test('two rules combine with AND or OR', async () => {
  const { page } = await open();
  await page.click('#tb-filter');
  await page.click('#f-add');
  await page.click('#f-add');
  const rows = page.locator('#f-rules .rule');
  await rows.nth(0).locator('.r-name').fill('Category');
  await rows.nth(0).locator('.r-val').fill('Walls');
  await rows.nth(1).locator('.r-name').fill('Level');
  await rows.nth(1).locator('.r-val').fill('Nula');
  await page.locator('#f-search').press('Enter');
  const both = expectIds(ruleState(['Category', 'eq', 'Walls'], ['Level', 'eq', 'Nula']));
  assert.equal(await count(page), both.length);
  assert.ok(await page.isVisible('#f-combine'));
  await page.selectOption('#f-combine', 'or');
  const either = expectIds({ ...ruleState(['Category', 'eq', 'Walls'], ['Level', 'eq', 'Nula']), combine: 'or' });
  assert.equal(await count(page), either.length);
  assert.ok(either.length > both.length);
  await page.close();
});

test('Isolate, Ghost and Hide matching show the right elements', async () => {
  const { page } = await open();
  await page.click('#tb-filter');
  await setRule(page, 'Category', 'eq', 'Walls');
  const n = stats.perCategory.Walls, all = stats.elements;
  const summary = async () => {
    const e = await els(page);
    return { match: e.filter((x) => x.match).length, shown: e.filter((x) => x.shown).length, ghost: e.filter((x) => x.ghost).length };
  };
  assert.deepEqual(await summary(), { match: n, shown: n, ghost: 0 });
  assert.equal(await page.textContent('#f-count'), `${n} of ${all} elements`);
  await page.click('#f-mode [data-mode="ghost"]');
  assert.deepEqual(await summary(), { match: n, shown: all, ghost: all - n });
  await page.click('#f-mode [data-mode="hide"]');
  assert.deepEqual(await summary(), { match: n, shown: all - n, ghost: 0 });
  // ghosts cannot be picked: in ghost mode only walls can be selected
  await page.click('#f-mode [data-mode="ghost"]');
  const box = await page.locator('#viewport canvas').boundingBox();
  for (const [fx, fy] of [[0.42, 0.5], [0.5, 0.45], [0.55, 0.6], [0.35, 0.55]]) {
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    const sel = (await page.evaluate(() => window.viewer.state())).selected;
    if (sel != null) assert.ok((await els(page)).find((e) => e.id === sel && e.category === 'Walls'), `picked ${sel} is a wall`);
  }
  await page.click('#f-clear');
  assert.deepEqual(await summary(), { match: all, shown: all, ghost: 0 });
  assert.equal(await page.textContent('#f-count'), `${all} elements`);
  await page.close();
});

test('search looks in IDs, names and every parameter value', async () => {
  const { page } = await open();
  await page.click('#tb-filter');
  for (const q of ['843064', 'šđčćž', 'kulir', 'HEB 300', 'stari most', 'M-7']) {
    await page.fill('#f-search', q);
    await page.locator('#f-search').press('Enter');
    const expected = expectIds({ ...emptyFilter(), search: q });
    assert.ok(expected.length > 0, q);
    assert.deepEqual(await matchIds(page), expected, q);
  }
  await page.fill('#f-search', 'nothing like this');
  await page.locator('#f-search').press('Enter');
  assert.equal(await count(page), 0);
  assert.match(await page.textContent('#f-list'), /No element matches/);
  await page.close();
});

test('facets: unchecking values, None and All', async () => {
  const { page } = await open();
  await page.click('#tb-filter');
  const cat = page.locator('#f-facets details[data-facet="category"]');
  await cat.locator('summary').click();
  await cat.locator('input[value="Walls"]').uncheck();
  assert.equal(await count(page), stats.elements - stats.perCategory.Walls);
  assert.equal(await cat.locator('.off').textContent(), '1 off');
  await cat.locator('[data-none]').click();
  assert.equal(await count(page), 0);
  await cat.locator('[data-all]').click();
  assert.equal(await count(page), stats.elements);
  const mat = page.locator('#f-facets details[data-facet="material"]');
  await mat.locator('summary').click();
  await mat.locator('[data-none]').click();
  await mat.locator('input[value="Kulir"]').check();
  assert.deepEqual(await matchIds(page), [843064]);
  await page.close();
});

test('the results list selects and zooms; Copy filtered IDs leaves out linked elements', async () => {
  let copied = null;
  const { page } = await open({
    init: () => {
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copied.push(t); } } });
    },
  });
  await page.click('#tb-filter');
  await setRule(page, 'Level', 'eq', 'Nula');
  const expected = expectIds(ruleState(['Level', 'eq', 'Nula']));
  const linked = data.filter((d) => d.link && expected.includes(d.id)).map((d) => d.id);
  assert.equal(linked.length, 3, 'the synthetic model has 3 linked foundations on Nula');
  await page.click('#f-copy');
  copied = (await page.evaluate(() => window.__copied)).at(-1);
  assert.deepEqual(copied.split(',').map(Number).sort(), expected.filter((id) => !linked.includes(id)));
  assert.match(await page.textContent('#f-copy'), new RegExp(`Copied ${expected.length - 3} IDs`));
  // the list: click an item -> selected and highlighted in the list
  const item = page.locator('#f-list button').nth(2);
  const id = Number(await item.locator('code').textContent());
  await item.click();
  assert.equal((await page.evaluate(() => window.viewer.state())).selected, id);
  assert.equal(await item.getAttribute('aria-current'), 'true');
  assert.equal(await page.textContent('#panel .idrow code'), String(id));
  await page.close();
});

test('Download .glb saves the model', async () => {
  const { page } = await open();
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#tb-download')]);
  assert.equal(download.suggestedFilename(), 'Sintetički model_Export.glb');
  const file = await download.path();
  assert.deepEqual(fs.readFileSync(file), glb);
  await page.close();
});

const state = (page) => page.evaluate(() => window.viewer.state());
const shownCount = async (page) => (await els(page)).filter((e) => e.shown).length;
const byId = (id) => data.find((d) => d.id === id);

/** Clicks the middle of the model and returns the selected element's metadata. */
async function clickModel(page) {
  const box = await page.locator('#viewport canvas').boundingBox();
  await page.mouse.click(box.x + box.width * 0.42, box.y + box.height / 2);
  await page.waitForSelector('#panel:not([hidden])');
  return byId((await state(page)).selected);
}

/** Selects an element through the search box and the results list. */
async function selectById(page, id) {
  if (!(await page.isVisible('#filter'))) await page.click('#tb-filter');
  await page.fill('#f-search', String(id));
  await page.locator('#f-search').press('Enter');
  await page.locator(`#f-list button[data-i]`).first().click();
  assert.equal((await state(page)).selected, id);
  await page.click('#f-clear');
}

test('Hide and Isolate from the bubble at the clicked element, with Undo and Show all', async () => {
  const { page, errors } = await open();
  const d = await clickModel(page);
  assert.ok(await page.isVisible('#pick'), 'the bubble shows at the clicked element');
  assert.ok(await page.isHidden('#panel .pactions'), 'not in Properties as well');
  assert.ok(await page.isVisible('#pick-dot'));
  const all = stats.elements;

  await page.click('#pk-hide');
  let s = await state(page);
  assert.equal(s.hidden, 1);
  assert.equal(s.selected, null, 'a hidden element is no longer selected');
  assert.ok(await page.isHidden('#pick'));
  assert.equal(await shownCount(page), all - 1);
  assert.equal((await els(page)).find((e) => e.id === d.id).shown, false);
  assert.equal(await page.textContent('#vis-text'), 'Hidden: 1 element');
  await page.click('#vis-undo');
  assert.equal((await state(page)).hidden, 0);
  assert.equal(await shownCount(page), all);
  assert.ok(await page.isHidden('#vis'));

  // Isolate ▼ Same category: only that category; the selection stays
  await clickModel(page);
  await page.click('#pick .pk-more[data-act="isolate"]');
  assert.ok(await page.isVisible('#pk-menu'));
  const n = stats.perCategory[d.category];
  assert.equal(await page.textContent('#pk-menu [data-scope="category"] .n'), String(n));
  assert.equal(await page.textContent('#pk-menu [data-scope="element"] .n'), '1');
  const sameType = data.filter((x) => x.category === d.category && x.family === d.family && x.type === d.type).length;
  assert.equal(await page.textContent('#pk-menu [data-scope="type"] .n'), String(sameType));
  await page.click('#pk-menu [data-scope="category"]');
  assert.ok(await page.isHidden('#pk-menu'));
  s = await state(page);
  assert.equal(s.isolated, n);
  assert.equal(s.selected, d.id);
  const shown = (await els(page)).filter((e) => e.shown);
  assert.equal(shown.length, n);
  assert.ok(shown.every((e) => e.category === d.category));
  assert.equal(await page.textContent('#vis-text'), `Isolated: ${n} elements`);

  // Hide ▼ Same type, inside the isolated category
  await page.click('#pick .pk-more[data-act="hide"]');
  await page.click('#pk-menu [data-scope="type"]');
  assert.equal(await shownCount(page), n - sameType);
  assert.match(await page.textContent('#vis-text'), new RegExp(`^Isolated: ${n} elements · Hidden: ${sameType} elements$`));
  await page.click('#vis-all');
  assert.equal(await shownCount(page), all);
  assert.deepEqual([(await state(page)).hidden, (await state(page)).isolated], [0, null]);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Revit shortcuts: HH, HI, HC, IC, HR and Ctrl+Z; typing in a box does not trigger them', async () => {
  const { page } = await open();
  const all = stats.elements;
  const d = await clickModel(page);
  const n = stats.perCategory[d.category];
  const keys = async (...k) => { for (const x of k) await page.keyboard.press(x); };

  await keys('h', 'i');
  assert.equal(await shownCount(page), 1);
  await keys('h', 'r');
  assert.equal(await shownCount(page), all);
  await keys('i', 'c');
  assert.equal(await shownCount(page), n);
  await keys('Control+z');
  assert.equal(await shownCount(page), all, 'Ctrl+Z undoes IC');
  await keys('h', 'c');
  assert.equal(await shownCount(page), all - n);
  assert.equal((await state(page)).selected, null);
  await keys('h', 'r');
  assert.equal(await shownCount(page), all);

  await selectById(page, 843064);
  await page.locator('#f-search').focus();
  await keys('h', 'h');
  assert.equal((await state(page)).hidden, 0, 'keys typed in the search box are text');
  // that text filters the model after a short pause, which can take the selection away: select again
  await selectById(page, 843064);
  await page.evaluate(() => document.activeElement.blur());
  await keys('h', 'h');
  assert.equal((await state(page)).hidden, 1);
  assert.equal((await els(page)).find((e) => e.id === 843064).shown, false);

  // the results list shows hand-hidden elements dimmed; picking one shows it again
  await page.fill('#f-search', '843064');
  await page.locator('#f-search').press('Enter');
  // the search filters after a short pause: wait for the list to show the element
  await page.waitForFunction(() => document.querySelector('#f-list button[data-i] code')?.textContent === '843064');
  const item = page.locator('#f-list button[data-i]').first();
  assert.equal(await item.getAttribute('class'), 'off');
  await item.click();
  assert.equal((await els(page)).find((e) => e.id === 843064).shown, true);
  assert.equal((await state(page)).selected, 843064);
  await page.close();
});

test('property rows: Filter on value, Colour by and Copy value', async () => {
  const { page } = await open({
    init: () => {
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copied.push(t); } } });
    },
  });
  await selectById(page, 843064);
  await page.click('#tb-filter');   // closed: Filter on value must open it again
  assert.ok(await page.isHidden('#filter'));

  const rowAction = async (field, action) => {
    const r = page.locator(`#panel [data-f="${field}"]`).first();
    await r.hover();
    await r.locator(`[data-a="${action}"]`).click();
  };
  await rowAction('Level', 'filter');
  assert.ok(await page.isVisible('#filter'));
  assert.equal(await page.inputValue('#f-rules .rule .r-name'), 'Level');
  assert.equal(await page.inputValue('#f-rules .rule .r-op'), 'eq');
  assert.equal(await page.inputValue('#f-rules .rule .r-val'), 'Nula');
  assert.deepEqual(await matchIds(page), expectIds(ruleState(['Level', 'eq', 'Nula'])));

  await rowAction('Type', 'filter');
  assert.equal(await page.locator('#f-rules .rule').count(), 2);
  assert.deepEqual(await matchIds(page), expectIds(ruleState(['Level', 'eq', 'Nula'], ['Type', 'eq', 'Obloga od Kulira'])));
  // a second value of the same parameter replaces the first, instead of matching nothing
  await rowAction('Level', 'filter');
  assert.equal(await page.locator('#f-rules .rule').count(), 2);

  // an instance parameter, as Revit writes it
  await page.click('#f-clear');
  await page.locator('#panel details summary', { hasText: 'Instance parameters' }).click();
  await rowAction('Volume', 'filter');
  assert.equal(await page.inputValue('#f-rules .rule .r-val'), '8.53 m³');
  assert.deepEqual(await matchIds(page), expectIds(ruleState(['Volume', 'eq', '8.53 m³'])));
  // the material list
  await page.click('#f-clear');
  await rowAction('Material', 'filter');
  assert.deepEqual(await matchIds(page), [843064]);

  await rowAction('Level', 'copy');
  assert.equal((await page.evaluate(() => window.__copied)).at(-1), 'Nula');

  await rowAction('Type', 'colour');
  assert.ok(await page.isVisible('#colour'));
  const c = (await state(page)).colour;
  assert.equal(c.field, 'Type');
  assert.equal(c.kind, 'values');
  assert.equal(c.entries.reduce((a, e) => a + e.count, 0), stats.elements);
  assert.equal(await page.inputValue('#c-field'), 'Type');
  await page.close();
});

test('property rows: Add to Quantities, a number as a column (its sum), anything else to Group by; there already: only opened', async () => {
  const { page, errors } = await open();
  await selectById(page, 843064);
  const rowAction = async (field, action) => {
    const r = page.locator(`#panel [data-f="${field}"]`).first();
    await r.hover();
    await r.locator(`[data-a="${action}"]`).click();
  };
  const r = page.locator('#panel [data-f="Level"]').first();
  await r.hover();
  assert.deepEqual(await r.locator('.acts button').evaluateAll((l) => l.map((b) => b.dataset.a)), ['copy', 'colour', 'filter', 'qto']);
  assert.equal(await r.locator('[data-a="qto"]').getAttribute('title'), 'Add to Quantities');
  assert.ok(await page.isHidden('#qto'));
  const spec = async () => (await qtoOf(page)).spec;
  const before = await spec();
  await rowAction('Level', 'qto');
  assert.ok(await page.isVisible('#qto'), 'the table opens');
  assert.deepEqual((await spec()).groupBy, [...before.groupBy, 'Level']);
  assert.ok((await qtoOf(page)).head.includes('Level'));
  await rowAction('Type', 'qto');
  assert.deepEqual((await spec()).groupBy, [...before.groupBy, 'Level'], 'there already: not twice');
  await page.locator('#panel details summary', { hasText: 'Instance parameters' }).click();
  await rowAction('Volume', 'qto');
  assert.deepEqual((await spec()).columns.filter((c) => c.name === 'Volume').map((c) => c.agg), ['sum'], 'a number: a column, summed');
  await page.click('#q-close');
  await rowAction('Volume', 'qto');
  assert.ok(await page.isVisible('#qto'), 'closed: opened again');
  assert.equal((await spec()).columns.filter((c) => c.name === 'Volume').length, 1, 'there already: not twice');
  await rowAction('Material', 'qto');
  assert.ok((await spec()).groupBy.includes('Material'));
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Colour by: values, every one coloured, number range, material per part, legend, theme and Off', async () => {
  const { page, errors } = await open();
  const original = await els(page);
  await page.click('#tb-colour');
  assert.ok(await page.isVisible('#colour'));
  assert.equal(await page.isDisabled('#c-kind [data-kind="range"]'), true);

  // every drawn colour is its legend colour
  const checkColours = async () => {
    const s = await state(page);
    for (const e of await els(page)) {
      for (const [k, col] of e.colours.entries()) {
        const tone = e.tones.length === 1 ? e.tones[0] : null;
        if (tone) assert.equal(col, s.colour.tones[tone], `${e.id} part ${k}`);
        else assert.ok(Object.values(s.colour.tones).includes(col), `${e.id} part ${k}: ${col}`);
      }
    }
  };

  await page.click('#c-quick [data-field="Category"]');
  let s = (await state(page)).colour;
  assert.deepEqual(s.entries.map((e) => [e.label, e.count]), Object.entries(stats.perCategory));
  assert.deepEqual(s.entries.map((e) => e.tone), ['s1', 's2', 's3', 's4', 's5', 's6']);
  assert.equal(await page.locator('#c-legend > li').count(), 6);
  assert.equal(await page.getAttribute('#c-quick [data-field="Category"]', 'aria-pressed'), 'true');
  assert.ok(await page.isVisible('#tb-colour-dot'));
  await checkColours();

  // ten types: each its own colour, eight from the palette and two generated
  await page.click('#c-quick [data-field="Type"]');
  s = (await state(page)).colour;
  assert.equal(s.entries.length, 10);
  assert.ok(!s.entries.some((e) => e.label === 'Other'));
  assert.deepEqual(s.entries.map((e) => e.tone).filter((t) => t[0] === 'x').sort(), ['x1', 'x2']);
  assert.equal(new Set(s.entries.map((e) => s.tones[e.tone])).size, 10, 'ten different colours');
  assert.match(await page.textContent('#c-note'), /^10 values, each with its own colour/);
  assert.equal(await page.locator('#c-legend details').count(), 0);
  // each legend swatch is the colour drawn
  for (const [i, e] of s.entries.entries()) assert.equal(await swatchHex(page, i), s.tones[e.tone]);
  await checkColours();

  // materials colour each part: the floors' ceramic top differs from the concrete body
  await page.click('#c-quick [data-field="Material"]');
  const floor = (await els(page)).find((e) => e.category === 'Floors');
  assert.equal(floor.tones.length, 2);
  assert.notEqual(floor.colours[0], floor.colours[1]);
  await checkColours();

  // a typed parameter name; numbers can be shown as a range
  await page.fill('#c-field', 'volume');
  s = (await state(page)).colour;
  assert.equal(s.field, 'Volume');
  assert.equal(s.kind, 'values');
  assert.equal(s.canRange, true);
  await page.click('#c-kind [data-kind="range"]');
  s = (await state(page)).colour;
  assert.equal(s.kind, 'range');
  assert.deepEqual(s.entries.map((e) => e.tone), ['q1', 'q2', 'q3', 'q4']);
  assert.equal(s.entries.reduce((a, e) => a + e.count, 0), stats.elements);
  assert.deepEqual(s.entries.map((e) => [e.label, e.count]), [['0.72 m³', 72], ['0.93 m³', 64], ['2.02 – 8.53 m³', 77], ['9.25 – 30 m³', 92]]);
  await checkColours();

  // unticking a legend row hides those elements; ticking shows them again
  await page.locator('#c-legend input[data-entry="0"]').uncheck();
  assert.equal((await state(page)).hidden, s.entries[0].count);
  assert.equal(await shownCount(page), stats.elements - s.entries[0].count);
  assert.ok(await page.isVisible('#vis'));
  await page.locator('#c-legend input[data-entry="0"]').check();
  assert.equal(await shownCount(page), stats.elements);

  // the colours follow the page theme
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.waitForFunction(() => window.viewer.state().colour.tones.q1 === '#184f95');
  await checkColours();

  await page.click('#c-off');
  assert.equal((await state(page)).colour, null);
  assert.ok(await page.isHidden('#tb-colour-dot'));
  assert.deepEqual((await els(page)).map((e) => e.colours), original.map((e) => e.colours));
  assert.deepEqual(errors(), []);
  await page.close();
});

/** The colour shown on legend swatch i, as '#rrggbb'. */
const swatchHex = (page, i) => page.evaluate((i) => {
  const m = getComputedStyle(document.querySelector(`#c-legend button[data-colour="${i}"]`)).backgroundColor.match(/\d+/g);
  return `#${m.slice(0, 3).map((v) => Number(v).toString(16).padStart(2, '0')).join('')}`;
}, i);

test('Colour by: the picker: Palette first, one click; Custom with the full picker, hex and RGB; keys', async () => {
  const { page, errors } = await open();
  await page.click('#tb-colour');
  await page.click('#c-quick [data-field="Category"]');
  const s = (await state(page)).colour;
  const first = s.entries[0];
  assert.ok(await page.isHidden('#cpick'));

  // a swatch opens the picker on the Palette tab, named after the row
  await page.click('#c-legend button[data-colour="0"]');
  assert.ok(await page.isVisible('#cpick'));
  assert.equal(await page.textContent('#cp-title'), first.label);
  assert.equal(await page.getAttribute('#c-legend button[data-colour="0"]', 'aria-expanded'), 'true');
  assert.equal(await page.getAttribute('#cp-t-pal', 'aria-selected'), 'true');
  assert.ok(await page.isVisible('#cp-grid'));
  assert.ok(await page.isHidden('#cp-own'));
  assert.equal(await page.locator('#cp-grid button').count(), 72);
  assert.equal(await page.textContent('#cp-name'), 'Custom colour');   // the viewer's blue is not in the palette
  // the picker stays on screen, below the swatch
  const sw = await page.locator('#c-legend button[data-colour="0"]').boundingBox();
  const box = await page.locator('#cpick').boundingBox();
  assert.ok(box.y >= sw.y + sw.height && box.y + box.height <= 800 && box.x >= 0 && box.x + box.width <= 1280, JSON.stringify(box));

  // going over the palette: the colours keep their size and place, short names or long, the name whole
  const sizes = async () => page.evaluate(() => {
    const r = (q) => document.querySelector(q).getBoundingClientRect();
    const b = r('#cp-grid button:last-child'), c = r('#cpick');
    return [b.x, b.width, c.width, c.height].map((v) => v.toFixed(2)).join(' ');
  });
  const still = await sizes();
  for (const name of ['Teal', 'Light process blue', 'Pale reflex blue', 'Rubine']) {
    await page.hover(`#cp-grid button[aria-label="${name}"]`);
    assert.equal(await page.textContent('#cp-name'), name);
    assert.equal(await sizes(), still, name);
    assert.ok(await page.evaluate(() => { const n = document.querySelector('#cp-name'); return n.scrollWidth <= n.clientWidth; }), `${name} not cut off`);
  }

  // pointing at a colour names it; one click colours the row and closes the picker
  await page.hover('#cp-grid button[aria-label="Rubine"]');
  assert.equal(await page.textContent('#cp-name'), 'Rubine');
  const rubine = await page.getAttribute('#cp-grid button[aria-label="Rubine"]', 'data-hex');
  await page.click('#cp-grid button[aria-label="Rubine"]');
  assert.ok(await page.isHidden('#cpick'));
  assert.equal((await state(page)).colour.picked[first.label], rubine);
  assert.equal(await swatchHex(page, 0), rubine);
  await page.waitForFunction((c) => window.viewer.elements().some((e) => e.colours.includes(c)), rubine);   // drawn on the next frame
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.colour), '0', 'the focus is back on the swatch');

  // again: the colour in use is marked and named
  await page.click('#c-legend button[data-colour="0"]');
  assert.equal(await page.getAttribute('#cp-grid button[aria-label="Rubine"]', 'aria-pressed'), 'true');
  assert.equal(await page.textContent('#cp-name'), 'Rubine');
  // the same swatch again closes it
  await page.click('#c-legend button[data-colour="0"]');
  assert.ok(await page.isHidden('#cpick'));

  // Custom: clicking the tab opens the browser's own picker at once (counted here, not opened)
  await page.evaluate(() => { window.shownPickers = 0; HTMLInputElement.prototype.showPicker = function () { window.shownPickers++; }; });
  await page.click('#c-legend button[data-colour="0"]');
  await page.click('#cp-t-own');
  assert.equal(await page.evaluate(() => window.shownPickers), 1);
  assert.equal(await page.getAttribute('#cp-t-own', 'aria-selected'), 'true');
  assert.ok(await page.isVisible('#cp-own'));
  assert.ok(await page.isHidden('#cp-grid'));
  assert.equal(await page.inputValue('#cp-input'), rubine);
  await page.locator('#cp-input').fill('#ff00ff');
  await page.waitForFunction(() => window.viewer.elements().some((e) => e.colours.includes('#ff00ff')));
  assert.equal(await page.inputValue('#cp-hex'), '#ff00ff');
  assert.equal(await page.inputValue('#cp-rgb'), '255 0 255');
  assert.equal(await swatchHex(page, 0), '#ff00ff');
  // a typed code applies as soon as it is whole; Revit's RGB too
  await page.fill('#cp-hex', '#12');
  assert.equal(await page.getAttribute('#cp-hex', 'aria-invalid'), '');
  assert.equal((await state(page)).colour.picked[first.label], '#ff00ff');
  await page.fill('#cp-hex', '2a9d8f');
  await page.waitForFunction(() => window.viewer.elements().some((e) => e.colours.includes('#2a9d8f')));
  assert.equal(await page.getAttribute('#cp-hex', 'aria-invalid'), null);
  assert.equal(await page.inputValue('#cp-rgb'), '42 157 143');
  await page.fill('#cp-rgb', '200, 16, 46');
  await page.waitForFunction(() => window.viewer.elements().some((e) => e.colours.includes('#c8102e')));
  assert.equal(await page.inputValue('#cp-rgb'), '200, 16, 46', 'the box being typed in is left alone');
  assert.equal(await page.inputValue('#cp-hex'), '#c8102e');
  assert.equal(await page.textContent('#cp-name'), 'Custom colour');

  // Esc closes the picker only: the colour stays, and the swatch has the focus
  await page.press('#cp-rgb', 'Escape');
  assert.ok(await page.isHidden('#cpick'));
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.colour), '0');
  assert.equal((await state(page)).colour.picked[first.label], '#c8102e');
  // a click elsewhere closes it too
  await page.click('#c-legend button[data-colour="1"]');
  assert.equal(await page.textContent('#cp-title'), s.entries[1].label);
  await page.mouse.click(900, 400);
  assert.ok(await page.isHidden('#cpick'));

  // keys: Enter opens on the Palette tab, arrows move, Enter picks
  await page.focus('#c-legend button[data-colour="1"]');
  await page.keyboard.press('Enter');
  assert.ok(await page.isVisible('#cpick'));
  assert.equal(await page.getAttribute('#cp-t-pal', 'aria-selected'), 'true', 'Palette first every time');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Pale yellow');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Marigold');
  assert.equal(await page.textContent('#cp-name'), 'Marigold');
  const marigold = await page.evaluate(() => document.activeElement.dataset.hex);
  await page.keyboard.press('Enter');
  assert.ok(await page.isHidden('#cpick'));
  assert.equal((await state(page)).colour.picked[s.entries[1].label], marigold);

  // changing what is coloured closes an open picker
  await page.click('#c-legend button[data-colour="0"]');
  await page.click('#c-quick [data-field="Level"]');
  assert.ok(await page.isHidden('#cpick'));
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Colour by: pick your own colours; remembered, kept in views, Reset colours', async () => {
  const { page, errors } = await open();
  // the browser's own picker is not opened in the tests
  await page.evaluate(() => { HTMLInputElement.prototype.showPicker = () => {}; });
  /** Colour legend row i through the picker's Custom tab. */
  const setColour = async (i, hex) => {
    if (await page.isHidden('#colour')) await page.click('#tb-colour');   // one panel at a time in the dock
    await page.click(`#c-legend button[data-colour="${i}"]`);
    await page.click('#cp-t-own');
    await page.locator('#cp-input').fill(hex);
    await page.keyboard.press('Escape');
  };
  await page.click('#tb-colour');
  await page.click('#c-quick [data-field="Category"]');
  let s = (await state(page)).colour;
  const first = s.entries[0];
  const drawn = async (label) => {
    const st = (await state(page)).colour;
    const tone = st.entries.find((e) => e.label === label).tone;
    const cols = new Set();
    for (const e of await els(page)) if (e.tones?.length === 1 && e.tones[0] === tone) for (const c of e.colours) cols.add(c);
    return [...cols];
  };
  assert.ok(await page.isHidden('#c-reset'));

  // a colour picked in the legend is drawn at once
  await setColour(0, '#ff00ff');
  await page.waitForFunction(() => window.viewer.elements().some((e) => e.colours.includes('#ff00ff')));
  assert.deepEqual(await drawn(first.label), ['#ff00ff']);
  s = (await state(page)).colour;
  assert.deepEqual(s.picked, { [first.label]: '#ff00ff' });
  assert.equal(s.tones[first.tone], '#ff00ff');
  assert.ok(await page.isVisible('#c-reset'));
  // the other categories keep theirs
  assert.notEqual(s.tones[s.entries[1].tone], '#ff00ff');

  // a view keeps the colours as they were
  await page.click('#tb-views');
  await page.fill('#v-name', 'Magenta');
  await page.press('#v-name', 'Enter');
  assert.deepEqual((await page.evaluate(() => window.viewer.capture())).colour.colours, { [first.label]: '#ff00ff' });
  await setColour(0, '#00ff00');
  await page.waitForFunction(() => window.viewer.elements().some((e) => e.colours.includes('#00ff00')));
  await page.click('#tb-views');   // one panel at a time: Colour took its place
  await page.click('#v-list [data-a="go"]');
  await page.waitForFunction(() => window.viewer.elements().some((e) => e.colours.includes('#ff00ff')));
  assert.deepEqual(await drawn(first.label), ['#ff00ff']);

  // remembered in this browser: after a reload the same category is green again
  await page.reload();
  await page.waitForSelector('#status', { state: 'hidden' });
  await page.click('#tb-colour');
  await page.click('#c-quick [data-field="Category"]');
  assert.deepEqual(await drawn(first.label), ['#00ff00']);
  assert.equal(await swatchHex(page, 0), '#00ff00');

  // Reset colours: the viewer's own again, and forgotten
  await page.click('#c-reset');
  s = (await state(page)).colour;
  assert.deepEqual(s.picked, {});
  assert.equal(s.tones[first.tone], '#2a78d6');
  assert.deepEqual(await drawn(first.label), ['#2a78d6']);
  assert.ok(await page.isHidden('#c-reset'));
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('rte-colours')).Category), undefined);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Colour by: Transparency with the colour: drawn see-through in it and still clicked; remembered, kept in views, reset', async () => {
  const { page, errors } = await open();
  await page.evaluate(() => { HTMLInputElement.prototype.showPicker = () => {}; });
  await page.click('#tb-colour');
  await page.click('#c-quick [data-field="Category"]');
  const s0 = (await state(page)).colour;
  const wi = s0.entries.findIndex((e) => e.label === 'Walls');
  const walls = s0.entries[wi];
  /** How the shown elements of a legend row are drawn: 'pass alpha' of their meshes. */
  const drawnOf = async (label) => {
    const st = (await state(page)).colour;
    const tone = st.entries.find((e) => e.label === label).tone;
    const out = new Set();
    for (const e of await els(page)) if (e.shown && e.tones?.length === 1 && e.tones[0] === tone) for (const d of e.drawn) out.add(`${d.pass} ${d.alpha}`);
    return [...out].sort();
  };
  const wallIds = new Set((await els(page)).filter((e) => e.category === 'Walls').map((e) => e.id));
  const wallMeshes = (await els(page)).filter((e) => wallIds.has(e.id)).reduce((n, e) => n + e.drawn.length, 0);
  assert.deepEqual(await drawnOf('Walls'), ['scene 1']);
  // a spot where a wall is in front
  const box = await page.locator('#viewport canvas').boundingBox();
  let spot = null;
  for (let fx = 0.3; fx <= 0.7 && !spot; fx += 0.02) {
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * 0.6);
    const id = (await state(page)).selected;
    if (wallIds.has(id)) spot = { x: box.x + box.width * fx, y: box.y + box.height * 0.6, id };
  }
  assert.ok(spot, 'a wall in front somewhere');
  await page.keyboard.press('Escape');
  if (await page.isHidden('#colour')) await page.click('#tb-colour');

  // the picker: Transparency under the Palette tab, solid at first
  await page.click(`#c-legend button[data-colour="${wi}"]`);
  assert.ok(await page.isVisible('#cp-alpha'));
  assert.deepEqual([await page.inputValue('#cp-alpha'), await page.textContent('#cp-alpha-v'), await page.getAttribute('#cp-alpha', 'max')], ['0', '0 %', '90']);
  assert.equal(await page.getAttribute('#cp-alpha', 'aria-valuetext'), 'solid');
  // 60 %: the walls drawn see-through at once, in their own colour; the rest stay solid
  const before = await page.evaluate(() => window.viewer.stats());
  await page.locator('#cp-alpha').fill('60');
  await page.waitForFunction(() => window.viewer.stats().batches.seeThrough > 0);
  // the walls drawn in a pass of their own: more draw calls in a frame
  await page.waitForFunction((c) => window.viewer.stats().calls > c, before.calls, { timeout: 5000 });
  assert.deepEqual(await drawnOf('Walls'), ['see-through 0.4']);
  assert.deepEqual(await drawnOf('Floors'), ['scene 1']);
  assert.equal((await page.evaluate(() => window.viewer.stats())).batches.seeThrough, wallMeshes);
  let s = (await state(page)).colour;
  assert.deepEqual(s.transparency, { Walls: 60 });
  assert.deepEqual(s.alphas, { [walls.tone]: 0.4 });
  assert.deepEqual(s.picked, {}, 'the colour stays the viewer\'s');
  assert.equal(s.tones[walls.tone], s0.tones[walls.tone]);
  assert.deepEqual([await page.textContent('#cp-alpha-v'), await page.getAttribute('#cp-alpha', 'aria-valuetext')], ['60 %', '60 % transparent']);
  const sw = `#c-legend button[data-colour="${wi}"]`;
  assert.equal(await page.getAttribute(sw, 'aria-label'), 'Colour of Walls, 60 % transparent');
  assert.match(await page.evaluate((q) => getComputedStyle(document.querySelector(q)).backgroundImage, sw), /^linear-gradient/, 'the swatch shows it');
  assert.match(await page.evaluate(() => getComputedStyle(document.querySelector('#cp-sw')).backgroundImage), /^linear-gradient/);
  assert.ok(await page.isVisible('#c-reset'));

  // under the Custom tab too; a colour picked keeps the transparency; arrow keys step by 5
  await page.click('#cp-t-own');
  assert.ok(await page.isVisible('#cp-alpha'));
  await page.locator('#cp-input').fill('#ff00ff');
  await page.waitForFunction(() => window.viewer.elements().some((e) => e.colours.includes('#ff00ff')));
  assert.deepEqual(await drawnOf('Walls'), ['see-through 0.4']);
  await page.focus('#cp-alpha');
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(() => window.viewer.state().colour.transparency.Walls === 55);
  await page.waitForFunction(() => window.viewer.elements().some((e) => e.drawn.some((d) => d.alpha === 0.45)));   // drawn on the next frame
  assert.deepEqual(await drawnOf('Walls'), ['see-through 0.45']);
  await page.keyboard.press('Escape');
  assert.ok(await page.isHidden('#cpick'));

  // still clicked: the wall in front is selected, and drawn as every selection is
  await page.mouse.click(spot.x, spot.y);
  assert.equal((await state(page)).selected, spot.id);
  const sel = (await els(page)).find((e) => e.id === spot.id);
  assert.deepEqual([...new Set(sel.drawn.map((d) => `${d.pass} ${d.alpha}`))], ['highlighted 1']);
  await page.keyboard.press('Escape');
  await page.waitForFunction((id) => window.viewer.elements().find((e) => e.id === id).drawn.every((d) => d.pass === 'see-through'), spot.id);
  // with the cube, a row unticked is a Ghost, not see-through
  if (await page.isHidden('#colour')) await page.click('#tb-colour');
  await page.click('#vis-ghost');
  await page.locator(`#c-legend input[data-entry="${wi}"]`).uncheck();
  assert.equal((await state(page)).ghostRest, true);
  assert.equal((await els(page)).find((e) => e.id === spot.id).drawn[0].pass, 'ghost');
  await page.locator(`#c-legend input[data-entry="${wi}"]`).check();
  await page.click('#vis-ghost');

  // a view keeps it; taken back after a change
  await page.click('#tb-views');
  await page.fill('#v-name', 'See-through walls');
  await page.press('#v-name', 'Enter');
  assert.deepEqual((await page.evaluate(() => window.viewer.capture())).colour.transparency, { Walls: 55 });
  await page.click('#tb-colour');
  await page.click(sw);
  await page.locator('#cp-alpha').fill('0');
  await page.waitForFunction(() => window.viewer.stats().batches.seeThrough === 0);
  assert.deepEqual(await drawnOf('Walls'), ['scene 1'], 'back to 0 %: solid');
  assert.deepEqual((await state(page)).colour.transparency, {});
  await page.keyboard.press('Escape');
  await page.click('#tb-views');
  await page.click('#v-list [data-a="go"]');
  await page.waitForFunction(() => window.viewer.stats().batches.seeThrough > 0);
  assert.deepEqual(await drawnOf('Walls'), ['see-through 0.45']);

  // remembered in this browser (the view's 55 % is not: the slider's 0 % was the last picked)
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('rte-transparency')).Category), undefined);
  await page.click('#tb-colour');
  await page.click(sw);
  await page.locator('#cp-alpha').fill('30');
  await page.keyboard.press('Escape');
  await page.reload();
  await page.waitForSelector('#status', { state: 'hidden' });
  await page.click('#tb-colour');
  await page.click('#c-quick [data-field="Category"]');
  await page.waitForFunction(() => window.viewer.stats().batches.seeThrough > 0);
  assert.deepEqual(await drawnOf('Walls'), ['see-through 0.7']);
  await page.click(sw);
  assert.equal(await page.inputValue('#cp-alpha'), '30');
  await page.keyboard.press('Escape');

  // Reset colours: solid again, and forgotten
  await page.click('#c-reset');
  await page.waitForFunction(() => window.viewer.stats().batches.seeThrough === 0);
  assert.deepEqual(await drawnOf('Walls'), ['scene 1']);
  assert.deepEqual((await state(page)).colour.transparency, {});
  assert.ok(await page.isHidden('#c-reset'));
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('rte-transparency')).Category), undefined);
  assert.deepEqual(errors(), []);
  await page.close();
});

// ---------- cuts ----------
const cutState = async (page) => (await state(page)).cuts;
/** The Cuts panel open (a cut made while another panel is open leaves that one). */
const cutsOpen = async (page) => { if (await page.isHidden('#cuts')) await page.click('#tb-cuts'); };
/** Where along its axis a square plane sits: n·p + c = 0. */
const planeAt = (p) => { const k = p.normal.findIndex((v) => Math.abs(v) === 1); return { k, v: -p.constant / p.normal[k] }; };

test('Cut: Add cut on the clicked face, move it, Flip and Remove; clicks skip what is cut away', async () => {
  const { page, errors } = await open();
  const box = await page.locator('#viewport canvas').boundingBox();
  const at = [box.x + box.width * 0.3, box.y + box.height * 0.55];
  await page.mouse.click(...at);
  const wall = (await state(page)).selected;
  assert.ok(wall, 'clicked an element');
  const el = (await els(page)).find((e) => e.id === wall);
  await page.click('#pk-cut');
  let c = await cutState(page);
  assert.equal(c.planes.length, 1);
  assert.ok(await page.isVisible('#cuts'));
  // a square plane on one face of the clicked element, keeping what is behind that face; it clips
  // 1 mm past the face (snug), so the face stays drawn
  const { k, v } = planeAt({ ...c.planes[0], constant: c.planes[0].constant - 0.001 });
  assert.ok(k >= 0, `square normal ${c.planes[0].normal}`);
  assert.ok([el.box[0][k], el.box[1][k]].some((f) => Math.abs(f - v) < 1e-6), `plane at ${v}, element ${el.box[0][k]}..${el.box[1][k]}`);
  assert.equal(c.planes[0].offset, 0);
  assert.equal(c.planes[0].snug, true);

  // again from near one end of that face, so the arrow (where the face was clicked) is away
  // from the point used to check picking, near the other end
  await page.click('#cut-list [data-a="remove"]');
  const onFace = (frac) => {
    const p = [0, 1, 2].map((i) => (el.box[0][i] + el.box[1][i]) / 2);
    // along the face's longer horizontal side
    const span = (i) => el.box[1][i] - el.box[0][i];
    const j = k === 0 ? 2 : k === 2 ? 0 : (span(0) >= span(2) ? 0 : 2);
    p[k] = v;
    p[j] = el.box[0][j] + frac * (el.box[1][j] - el.box[0][j]);
    return p;
  };
  await page.keyboard.press('Escape');
  await page.mouse.click(...(await page.evaluate((p) => window.viewer.project(p), onFace(0.08))));
  assert.equal((await state(page)).selected, wall);
  await page.click('#pk-cut');
  const mid = await page.evaluate((p) => window.viewer.project(p), onFace(0.92));
  const [h] = await page.evaluate(() => window.viewer.handles());
  assert.ok(Math.hypot(mid[0] - h.at[0], mid[1] - h.at[1]) > 30, 'checking away from the arrow');

  // move it through the element: clicking there no longer finds it
  // a whole number of the slider's 0.01 m steps, past the far side of the element
  const through = Math.ceil((el.box[1][k] - el.box[0][k]) * 100) / 100 + 0.5;
  await page.locator('#cut-list input[type="range"]').fill(String(through));
  c = await cutState(page);
  assert.ok(Math.abs(c.planes[0].offset - through) < 1e-6);
  assert.match(await page.textContent('#cut-list output'), /^−\d+\.\d{3} m$/, 'into the element');
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Escape');
  await page.mouse.click(...mid);
  assert.notEqual((await state(page)).selected, wall, 'the cut-away element is not picked');

  // Flip keeps the other side: the element is back
  await page.click('#cut-list [data-a="flip"]');
  c = await cutState(page);
  assert.ok(Math.abs(c.planes[0].offset + through) < 1e-6);
  await page.keyboard.press('Escape');
  await page.mouse.click(...mid);
  assert.equal((await state(page)).selected, wall);

  await page.click('#cut-list [data-a="remove"]');
  assert.equal((await cutState(page)).planes.length, 0);
  assert.ok(await page.isHidden('#cuts'));
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Cuts on the rail: a cut made with no panel open opens it; with another open, that one stays, the count on the rail and in the top bar; Remove all closes it; empty, it says how to make one', async () => {
  const { page, errors } = await open();
  const box = await page.locator('#viewport canvas').boundingBox();
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.55);
  const id = (await state(page)).selected;
  assert.ok(id, 'clicked an element');
  await page.click('#pk-cut');
  assert.equal(await page.isVisible('#cuts'), true, 'opened by itself');
  assert.equal(await page.getAttribute('#tb-cuts', 'aria-expanded'), 'true');
  assert.deepEqual([await page.textContent('#tb-cuts-n'), await page.textContent('#cut-count')], ['1', '1']);
  assert.equal(await page.textContent('#vis-text'), 'Cuts: 1');
  assert.equal(await page.isVisible('#cut-empty'), false);
  // another panel takes its place; a cut made now leaves that one open, the counts go up
  await page.click('#tb-filter');
  assert.equal(await page.isVisible('#cuts'), false);
  await selectById(page, id);
  await page.click('#pk-cut');
  assert.equal((await cutState(page)).planes.length, 2);
  assert.equal(await page.isVisible('#filter'), true, 'the filter stays');
  assert.equal(await page.isVisible('#cuts'), false);
  assert.equal(await page.textContent('#tb-cuts-n'), '2');
  assert.match(await page.textContent('#vis-text'), /Cuts: 2/);
  // Cuts on the rail: both in it
  await page.click('#tb-cuts');
  assert.equal(await page.isVisible('#filter'), false);
  assert.equal(await page.locator('#cut-list li').count(), 2);
  // Remove all: the panel closes with the last one, the counts go
  await page.click('#cut-clear');
  assert.equal((await cutState(page)).planes.length, 0);
  for (const sel of ['#cuts', '#tb-cuts-n', '#vis-cuts', '#vis']) assert.equal(await page.isVisible(sel), false, `${sel} gone`);
  // opened with none: how to make one
  await page.click('#tb-cuts');
  assert.equal(await page.isVisible('#cut-empty'), true);
  for (const sel of ['#cut-clear', '#cut-count', '#cut-list']) assert.equal(await page.isVisible(sel), false, `${sel} hidden`);
  await page.click('#cut-close');
  assert.equal(await page.isVisible('#cuts'), false);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Cut: dragging the arrow moves the plane and does not orbit', async () => {
  const { page } = await open();
  const box = await page.locator('#viewport canvas').boundingBox();
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.55);
  await page.click('#pk-cut');
  const ref = (await els(page))[0].id;
  const before = await page.evaluate((id) => window.viewer.screenPoint(id), ref);
  const [h] = await page.evaluate(() => window.viewer.handles());
  await page.mouse.move(...h.at);
  await page.mouse.down();
  await page.mouse.move(h.at[0] + 50, h.at[1] - 30, { steps: 5 });
  await page.mouse.move(h.at[0] + 100, h.at[1] - 60, { steps: 5 });
  await page.mouse.up();
  const c = await cutState(page);
  assert.ok(Math.abs(c.planes[0].offset) > 0.5, `moved ${c.planes[0].offset}`);
  const after = await page.evaluate((id) => window.viewer.screenPoint(id), ref);
  assert.ok(Math.hypot(after[0] - before[0], after[1] - before[1]) < 1e-6, `the camera did not move: ${before} → ${after}`);
  await page.close();
});

test('the view turns about the Selection: its middle stays where it is on the screen, drawn see-through; with none, about the middle of the view as before', async () => {
  const { page, errors } = await open();
  const canvas = await page.locator('#viewport canvas').boundingBox();
  const centre = [canvas.x + canvas.width / 2, canvas.y + canvas.height / 2];
  const project = (p) => page.evaluate((q) => window.viewer.project(q), p);
  const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // the camera once it has stopped (the turn slows down after the drag)
  const still = async () => {
    let a = JSON.stringify(await page.evaluate(() => window.viewer.camera()));
    for (;;) {
      await page.waitForTimeout(150);
      const b = JSON.stringify(await page.evaluate(() => window.viewer.camera()));
      if (a === b) return JSON.parse(b);
      a = b;
    }
  };
  const turn = async () => {
    const x = canvas.x + canvas.width * 0.6, y = canvas.y + canvas.height * 0.75;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 140, y - 40, { steps: 8 });
    await page.mouse.up();
    return still();
  };
  const span = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // an element clicked off the middle of the view
  const cam = await still();
  await page.mouse.click(canvas.x + canvas.width * 0.3, canvas.y + canvas.height * 0.55);
  const id = (await page.evaluate(() => window.viewer.state())).selected;
  const picked = (await els(page)).find((e) => e.id === id);
  assert.ok(picked, 'an element selected');
  const mid = picked.box[0].map((v, i) => (v + picked.box[1][i]) / 2);
  let st = (await page.evaluate(() => window.viewer.stats())).batches;
  assert.ok(st.highlighted > 0 && st.litInScene === 0, `drawn see-through, in a pass of its own: ${JSON.stringify(st)}`);
  const cam0 = await still();
  // the view as it was; the target moved along the line of sight to the element's depth
  assert.ok(span(cam0.position, cam.position) < 1e-9, 'the camera did not move');
  assert.ok(apart(await project(cam0.target), centre) < 1);
  const dir = [0, 1, 2].map((i) => cam0.target[i] - cam0.position[i]), len = Math.hypot(...dir);
  const depth = [0, 1, 2].reduce((n, i) => n + (mid[i] - cam0.position[i]) * dir[i] / len, 0);
  assert.ok(Math.abs(len - depth) < 1e-6, `the target at the element's depth: ${len} / ${depth}`);
  const at0 = await project(mid);
  assert.ok(apart(at0, centre) > 50, `the element aside: ${at0}`);
  const cam1 = await turn();
  assert.ok(apart(cam1.position, cam0.position) > 1, 'it turned');
  const at1 = await project(mid);
  assert.ok(apart(at1, at0) < 1, `the element stays where it is on the screen: ${at0} → ${at1}`);
  assert.ok(apart(await project(cam1.target), centre) < 1, 'the target still in the middle');

  // none selected: about the target, in the middle of the view, as before: a point beside it moves
  await page.keyboard.press('Escape');
  assert.equal((await page.evaluate(() => window.viewer.stats())).batches.highlighted, 0);
  const cam2 = await still();
  const beside = [cam2.target[0] + 3, cam2.target[1], cam2.target[2]];
  const at2 = await project(beside);
  const cam3 = await turn();
  assert.ok(span(cam3.target, cam2.target) < 1e-6, 'about the target');
  assert.ok(apart(await project(cam3.target), centre) < 1);
  assert.ok(apart(await project(beside), at2) > 5, 'a point beside it moved on the screen');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Cut: Box cut around an element; arrows resize the box; Remove cuts in the top bar', async () => {
  const { page, errors } = await open();
  const column = (await els(page)).find((e) => e.category === 'Structural Columns');
  await selectById(page, column.id);
  await page.click('#pick .pk-more[data-act="cut"]');
  assert.deepEqual(await page.$$eval('#pk-menu button', (b) => b.map((x) => x.textContent)), ['Add cut', 'Box cut']);
  await page.click('#pk-menu [data-scope="box"]');
  let c = await cutState(page);
  for (let k = 0; k < 3; k++) {
    assert.ok(c.box[0][k] < column.box[0][k] && c.box[1][k] > column.box[1][k], `box contains the column on axis ${k}`);
    assert.ok(column.box[0][k] - c.box[0][k] < 1, 'only a little bigger');
  }
  assert.equal((await page.evaluate(() => window.viewer.handles())).length, 7, 'six arrows and the turn arrow');
  assert.equal(c.boxAngle, 0, 'a square column gets a box square to the axes');
  assert.match(await page.textContent('#cut-list'), /Box/);

  // drag the top arrow up
  await page.waitForTimeout(100);
  const top = (await page.evaluate(() => window.viewer.handles())).find((h) => h.axis === 'y' && h.side === 'max');
  const ref = await page.evaluate((id) => window.viewer.screenPoint(id), column.id);
  await page.mouse.move(...top.at);
  await page.mouse.down();
  await page.mouse.move(top.at[0], top.at[1] - 40, { steps: 8 });
  await page.mouse.up();
  const after = await cutState(page);
  assert.ok(after.box[1][1] > c.box[1][1] + 0.1, `top moved up: ${c.box[1][1]} -> ${after.box[1][1]}`);
  assert.deepEqual(after.box[0], c.box[0], 'the other faces stay');
  assert.deepEqual(await page.evaluate((id) => window.viewer.screenPoint(id), column.id), ref, 'no orbit while dragging');

  // Remove cuts in the top bar, beside what else is hidden, with the filter's panel open
  assert.equal(await page.isVisible('#filter'), true);
  assert.match(await page.textContent('#vis-text'), /Cuts: 1/);
  await page.click('#vis-cuts');
  c = await cutState(page);
  assert.deepEqual([c.planes.length, c.box], [0, null]);
  assert.equal((await page.evaluate(() => window.viewer.handles())).length, 0);
  assert.equal(await page.isVisible('#vis-cuts'), false);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Cut: a side of the section box dragged goes to a face square to it or a zone\'s side when it comes near, clipping 1 mm past it; Shift drags freely; an arrow clicked takes a distance typed', async () => {
  const { page, errors } = await open();
  const slab = (await els(page)).find((e) => e.id === 100221);
  await selectById(page, slab.id);
  await page.click('#pick .pk-more[data-act="cut"]');
  await page.click('#pk-menu [data-scope="box"]');
  await page.keyboard.press('Escape');   // nothing selected: the Hide / Isolate / Cut bar off the top arrow
  await page.waitForTimeout(100);
  const c0 = await cutState(page);
  assert.ok(c0.box[1][1] > slab.box[1][1] + 0.01, 'the box over the slab\'s top');
  const top = async () => (await page.evaluate(() => window.viewer.handles())).find((h) => h.axis === 'y' && h.side === 'max');
  const mid = [(c0.box[0][0] + c0.box[1][0]) / 2, (c0.box[0][2] + c0.box[1][2]) / 2];   // the arrow's line, up through the box's middle
  const onLine = (y) => page.evaluate((p) => window.viewer.project(p), [mid[0], y, mid[1]]);
  /** The top arrow dragged until the pointer is at `to` (client px), Shift held or not; the label by the pointer at the end. */
  const drag = async (to, shift = false) => {
    const h = await top();
    await page.mouse.move(...h.at);
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.down();
    await page.mouse.move(to[0], to[1], { steps: 10 });
    const tip = await page.textContent('#cut-tip');
    await page.mouse.up();
    if (shift) await page.keyboard.up('Shift');
    return tip;
  };

  // down to a hair over the slab's top, the pointer on it: the side at its level exactly
  const at = await onLine(slab.box[1][1]);
  let tip = await drag([at[0], at[1] - 2]);
  let c = await cutState(page);
  assert.ok(Math.abs(c.box[1][1] - slab.box[1][1]) < 1e-6, `at the slab's top: ${c.box[1][1]} vs ${slab.box[1][1]}`);
  assert.match(tip, /^−\d.* · to a face$/);
  assert.deepEqual(c.box[0], c0.box[0], 'the other sides stay');
  // it clips 1 mm over the slab's top, so the top stays drawn (a click on it still hits it)
  const topPlane = c.boxPlanes.findIndex((p) => p.normal[1] < -0.99);
  assert.deepEqual(c.boxSnug, ['y:max']);
  assert.ok(Math.abs(c.boxPlanes[topPlane].constant - (c.box[1][1] + 0.001)) < 1e-9, `1 mm over it: ${c.boxPlanes[topPlane].constant}`);

  // a zone from 1 m under the slab's top to 0.4 m over it: its top takes the side dragged near it
  // (+ Heights takes heights as the survey has them: one added first tells how far they are from the scene's)
  const heights = async (from, to) => {
    await page.click('#z-heights');
    await page.fill('#z-from', from.toFixed(3));
    await page.fill('#z-to', to.toFixed(3));
    await page.locator('#z-to').press('Enter');
    return (await page.evaluate(() => window.viewer.zones())).zones[0];
  };
  await page.click('#tb-zones');
  const k = 10 - (await heights(0, 10)).to;
  await page.click('#z-list li [data-za="remove"]');
  const zt = (await heights(slab.box[1][1] - 1 + k, slab.box[1][1] + 0.4 + k)).to;
  assert.ok(Math.abs(zt - (slab.box[1][1] + 0.4)) < 1e-3);
  await page.click('#tb-zones');
  const near = await onLine(zt);
  tip = await drag([near[0] + 1, near[1] + 4]);
  c = await cutState(page);
  assert.ok(Math.abs(c.box[1][1] - zt) < 1e-9, `at the zone's top: ${c.box[1][1]} vs ${zt}`);
  assert.match(tip, /^\+0\.40\d m · to Zone 2's side$/);
  assert.deepEqual(c.boxSnug, ['y:max'], 'a zone\'s side: 1 mm past it too');
  // the same with Shift: where the pointer is, a little off it
  await drag([near[0] + 1, near[1] + 6], true);
  c = await cutState(page);
  assert.ok(Math.abs(c.box[1][1] - zt) > 1e-4, `Shift: not snapped (${c.box[1][1]})`);
  assert.deepEqual([c.boxSnug, c.boxPlanes[topPlane].constant], [[], c.box[1][1]], 'not snapped: where it is');
  // up, over the slab's top far below: the side goes up with the pointer, not down to it
  const up = await top();
  const was = c.box[1][1];
  tip = await drag([up.at[0], up.at[1] - 30]);
  c = await cutState(page);
  assert.ok(c.box[1][1] > was + 0.05, `up: ${was} -> ${c.box[1][1]}`);
  assert.doesNotMatch(tip, / · to /);

  // a click on the arrow (no drag): a field; 0.25 and Enter moves the side out by that; Esc closes it
  const before = c.box[1][1];
  const h = await top();
  await page.mouse.click(...h.at);
  assert.equal(await page.isVisible('#cut-move'), true);
  assert.deepEqual((await cutState(page)).box[1][1], before, 'a click does not move it');
  await page.keyboard.type('0.25');
  await page.keyboard.press('Enter');
  assert.equal(await page.isVisible('#cut-move'), false);
  assert.ok(Math.abs((await cutState(page)).box[1][1] - (before + 0.25)) < 1e-9);
  // Esc closes it, and goes no further: the slab selected stays so
  await selectById(page, slab.id);
  const side = (await page.evaluate(() => window.viewer.handles())).find((x) => x.axis === 'x' && x.side === 'max');
  await page.mouse.click(...side.at);
  assert.equal(await page.isVisible('#cut-move'), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#cut-move'), false);
  assert.ok(Math.abs((await cutState(page)).box[1][1] - (before + 0.25)) < 1e-9);
  assert.equal((await state(page)).selected, slab.id, 'Esc in the field: still selected');
  assert.deepEqual(errors(), []);
  await page.close();
});

/** The centre of the section box in viewer space: its own centre, turned by its angle. */
const boxCentre = (c) => {
  const m = [0, 1, 2].map((k) => (c.box[0][k] + c.box[1][k]) / 2), a = (c.boxAngle * Math.PI) / 180;
  return [m[0] * Math.cos(a) + m[2] * Math.sin(a), m[1], -m[0] * Math.sin(a) + m[2] * Math.cos(a)];
};
const boxSize = (c) => [0, 1, 2].map((k) => c.box[1][k] - c.box[0][k]);
const close = (a, b, eps = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < eps);

test('Cut: the section box turns with its angle field and its round arrow; the arrows resize along its turned sides', async () => {
  const { page, errors } = await open();
  const column = (await els(page)).find((e) => e.category === 'Structural Columns');
  await selectById(page, column.id);
  await page.click('#pick .pk-more[data-act="cut"]');
  await page.click('#pk-menu [data-scope="box"]');
  const c0 = await cutState(page);
  await cutsOpen(page);
  const turnField = '#cut-list li[data-id="box"] input[type="number"]';
  assert.equal(await page.inputValue(turnField), '0');

  // 30° in the field: turned about its centre, the same size; its sides face the turned axes
  await page.fill(turnField, '30');
  let c = await cutState(page);
  assert.ok(Math.abs(c.boxAngle - 30) < 1e-9);
  assert.ok(close(boxCentre(c), boxCentre(c0)), 'turned about its centre');
  assert.ok(close(boxSize(c), boxSize(c0)), 'the same size');
  const xMin = c.boxPlanes[0].normal;
  assert.ok(close(xMin, [Math.cos(Math.PI / 6), 0, -Math.sin(Math.PI / 6)]), `x side faces 30° anticlockwise: ${xMin}`);
  assert.ok(close(c.boxPlanes[2].normal, [0, 1, 0]), 'the bottom stays level');
  await page.evaluate(() => document.activeElement.blur());

  // the round arrow turns it in whole degrees from where it started, and the view stays
  await page.waitForTimeout(100);
  const ref = await page.evaluate((id) => window.viewer.screenPoint(id), column.id);
  const turn = (await page.evaluate(() => window.viewer.handles())).find((h) => h.axis === 'turn');
  assert.ok(turn, 'a turn arrow');
  await page.mouse.move(...turn.at);
  await page.mouse.down();
  await page.mouse.move(turn.at[0] + 30, turn.at[1] + 25, { steps: 6 });
  await page.mouse.move(turn.at[0] + 60, turn.at[1] + 50, { steps: 6 });
  await page.mouse.up();
  const c1 = await cutState(page);
  const step = c1.boxAngle - 30;
  assert.ok(Math.abs(step) >= 1, `turned: ${c1.boxAngle}`);
  assert.ok(Math.abs(step - Math.round(step)) < 1e-9, `whole degrees: ${step}`);
  assert.ok(close(boxCentre(c1), boxCentre(c0)), 'still about its centre');
  assert.equal(await page.inputValue(turnField), String(Math.round(c1.boxAngle * 100) / 100));
  assert.deepEqual(await page.evaluate((id) => window.viewer.screenPoint(id), column.id), ref, 'no orbit while turning');

  // the x arrow moves the turned side out: only that side changes
  const xMax = (await page.evaluate(() => window.viewer.handles())).find((h) => h.axis === 'x' && h.side === 'max');
  const from = await page.evaluate((c) => window.viewer.project(c), boxCentre(c1));
  const dx = xMax.at[0] - from[0], dy = xMax.at[1] - from[1], len = Math.hypot(dx, dy);
  await page.mouse.move(...xMax.at);
  await page.mouse.down();
  await page.mouse.move(xMax.at[0] + (dx / len) * 20, xMax.at[1] + (dy / len) * 20, { steps: 4 });
  await page.mouse.move(xMax.at[0] + (dx / len) * 40, xMax.at[1] + (dy / len) * 40, { steps: 4 });
  await page.mouse.up();
  const c2 = await cutState(page);
  assert.ok(c2.box[1][0] > c1.box[1][0] + 0.05, `x side moved out: ${c1.box[1][0]} -> ${c2.box[1][0]}`);
  assert.deepEqual([c2.box[0], c2.box[1][1], c2.box[1][2], c2.boxAngle], [c1.box[0], c1.box[1][1], c1.box[1][2], c1.boxAngle]);

  // clicks: what the turned box cuts away is not picked, the column inside is
  await page.keyboard.press('Escape');
  await page.mouse.click(...(await page.evaluate((id) => window.viewer.screenPoint(id), column.id)));
  assert.equal((await state(page)).selected, column.id);
  await page.click('#cut-clear');
  assert.equal((await cutState(page)).box, null);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Cut: Box cut turns the box to fit a skewed beam or wall; a column and a round pier keep it square', async () => {
  const { page, errors } = await open({ file: path.join(out, 'turned.html') });
  // beam: 6 x 0.3 m turned 30° by its family instance; wall: 8 x 0.25 m turned 20° in its geometry
  for (const [id, angle, plan] of [[900101, 30, [6, 0.3]], [900102, 20, [8, 0.25]], [900103, 0, null], [900104, 0, null]]) {
    await selectById(page, id);
    await page.click('#pick .pk-more[data-act="cut"]');
    await page.click('#pk-menu [data-scope="box"]');
    const c = await cutState(page);
    assert.ok(Math.abs(c.boxAngle - angle) < 1e-4, `${id}: turned ${c.boxAngle}°, expected ${angle}°`);
    if (plan) {
      // tight: the element's own length and width plus the margin (5% of the box's diagonal)
      const s = boxSize(c);
      const bare = [plan[0], s[1], plan[1]];
      const m = (s[0] - plan[0]) / 2;
      assert.ok(m > 0 && Math.abs(s[2] - (plan[1] + 2 * m)) < 1e-4, `${id}: ${s} for ${bare}`);
      const height = s[1] - 2 * m;
      assert.ok(Math.abs(m - 0.05 * Math.hypot(plan[0], height, plan[1])) < 1e-4, `${id}: margin ${m}`);
    }
    await page.click('#vis-cuts');
    await page.keyboard.press('Escape');
  }
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Cut: Align to a face from an arrow\'s prompt: a side arrow turns the box to a vertical face, that side onto it (1 mm past); the top to a level face\'s height; a level face for a side: a note; Esc leaves; Edit box too', async () => {
  const { page, errors } = await open({ file: path.join(out, 'turned.html') });
  const all = await els(page);
  const wall = all.find((e) => e.id === 900102), col = all.find((e) => e.id === 900103);
  await selectById(page, col.id);
  await page.click('#pick .pk-more[data-act="cut"]');
  await page.click('#pk-menu [data-scope="box"]');
  await page.keyboard.press('Escape');
  assert.equal((await cutState(page)).boxAngle, 0, 'a column: square to the axes');
  const arrow = async (axis, side, kind = 'box') => (await page.evaluate(() => window.viewer.handles())).find((h) => h.kind === kind && h.axis === axis && h.side === side);
  // the box out past the wall: 20 m east, 5 m the other ways (typed with the view close on it: its arrows apart)
  await page.evaluate(([a, b]) => window.viewer.fitBox(a, b), [col.box[0].map((v) => v - 0.6), col.box[1].map((v) => v + 0.6)]);
  for (const [axis, side, by] of [['x', 'min', 5], ['x', 'max', 20], ['z', 'min', 5], ['z', 'max', 5]]) {
    await page.mouse.click(...(await arrow(axis, side)).at);
    await page.keyboard.type(String(by));
    await page.keyboard.press('Enter');
  }
  const c0 = await cutState(page);
  assert.ok(c0.box[1][0] > wall.box[1][0], `past the wall: ${c0.box[1][0]} vs ${wall.box[1][0]}`);
  // the column and the wall (8 m long, turned 20°, 16 m east of it) in view
  const lo = [0, 1, 2].map((k) => Math.min(col.box[0][k], wall.box[0][k]) - 2), hi = [0, 1, 2].map((k) => Math.max(col.box[1][k], wall.box[1][k]) + 2);
  await page.evaluate(([a, b]) => window.viewer.fitBox(a, b), [lo, hi]);
  await page.waitForTimeout(100);
  const align = () => page.evaluate(() => window.viewer.align());
  // a point on the wall's long face that looks at the camera, half way up; its normal
  const cam = await page.evaluate(() => window.viewer.camera());
  const wc = [0, 1, 2].map((k) => (wall.box[0][k] + wall.box[1][k]) / 2);
  const s20 = Math.sin(Math.PI / 9), k20 = Math.cos(Math.PI / 9);
  let n = [s20, 0, k20];
  if ((cam.position[0] - wc[0]) * n[0] + (cam.position[2] - wc[2]) * n[2] < 0) n = n.map((v) => -v);
  const onFace = [wc[0] + 0.125 * n[0] + 1.5 * k20, wc[1], wc[2] + 0.125 * n[2] - 1.5 * s20];   // along it, off its middle
  const face = await page.evaluate((p) => window.viewer.project(p), onFace);

  const top = await page.evaluate((p) => window.viewer.project(p), [wc[0], wall.box[1][1], wc[2]]);
  // the top arrow clicked: the prompt has Align to a face; clicked, it waits for a level face
  await page.mouse.click(...(await arrow('y', 'max')).at);
  assert.equal(await page.isVisible('#cut-move [data-a="align"]'), true);
  await page.click('#cut-move [data-a="align"]');
  assert.equal(await page.isVisible('#cut-move'), false, 'the prompt gives way');
  assert.deepEqual(await align(), { axis: 'y', side: 'max', edit: false, tip: 'Click a level face · Esc: leave', outline: false, kind: 'face' });
  // the wall's top: outlined; a click puts the box's top at its height, 1 mm over it, no turn
  await page.mouse.move(top[0], top[1]);
  await page.waitForFunction(() => window.viewer.align()?.outline === true);
  assert.match((await align()).tip, /^This side to its height/);
  await page.mouse.click(top[0], top[1]);
  assert.equal(await align(), null);
  let c = await cutState(page);
  assert.ok(Math.abs(c.box[1][1] - wall.box[1][1]) < 1e-6, `at the wall's top: ${c.box[1][1]} vs ${wall.box[1][1]}`);
  assert.deepEqual([c.boxAngle, c.boxSnug], [0, ['y:max']]);
  const c1 = c;

  // the x+ arrow: a vertical face it takes
  await page.mouse.click(...(await arrow('x', 'max')).at);
  await page.click('#cut-move [data-a="align"]');
  assert.deepEqual(await align(), { axis: 'x', side: 'max', edit: false, tip: 'Click a vertical face · Esc: leave', outline: false, kind: 'face' });
  // over the wall's top (level, drawn: 1 mm under the box's top): a note, no outline; a click there does nothing
  await page.mouse.move(top[0] + 1, top[1]);
  await page.waitForFunction(() => /^Not vertical/.test(window.viewer.align()?.tip ?? ''));
  assert.equal((await align()).outline, false);
  await page.mouse.click(top[0] + 1, top[1]);
  assert.ok(await align(), 'still waiting');
  assert.deepEqual(await cutState(page), c1);
  // over the long face: outlined; a click turns the box (-70°: its x along the face's normal, the
  // side toward the wall) and puts the side on the face, 1 mm past it
  await page.mouse.move(face[0], face[1]);
  await page.waitForFunction(() => window.viewer.align()?.outline === true);
  assert.match((await align()).tip, /^This side onto it/);
  await page.mouse.click(face[0], face[1]);
  assert.equal(await align(), null);
  c = await cutState(page);
  assert.ok(Math.abs(c.boxAngle + 70) < 1e-6, `turned ${c.boxAngle}°`);
  const dir = [Math.cos(-70 * Math.PI / 180), 0, -Math.sin(-70 * Math.PI / 180)];
  const along = (p) => p[0] * dir[0] + p[2] * dir[2];
  assert.ok(Math.abs(c.box[1][0] - along(onFace)) < 1e-4, `on the face: ${c.box[1][0]} vs ${along(onFace)}`);
  assert.ok(Math.abs(c.box[1][0] - along([wc[0] + 0.125 * n[0], 0, wc[2] + 0.125 * n[2]])) < 1e-4, 'the whole face, its middle too');
  assert.deepEqual(c.boxSnug, ['x:max', 'y:max'], 'the top still 1 mm over (a turn leaves top and bottom)');
  assert.ok(Math.abs(c.box[1][1] - c1.box[1][1]) < 1e-9 && Math.abs(c.box[0][1] - c1.box[0][1]) < 1e-9, 'top and bottom stay');

  // Esc leaves it as it was
  const before = await cutState(page);
  await page.mouse.click(...(await arrow('z', 'min')).at);
  await page.click('#cut-move [data-a="align"]');
  assert.ok(await align());
  await page.keyboard.press('Escape');
  assert.equal(await align(), null);
  assert.deepEqual(await cutState(page), before);
  assert.equal(await page.$('#align-tip'), null, 'its note gone');

  // Edit box on a box zone made from the box: the same, its own arrows (they cut nothing)
  await page.click('#tb-zones');
  await page.click('#z-box');
  await page.click('#z-form [type="submit"]');
  await page.click('#vis-cuts');
  await page.click('#z-list li[data-id="z1"] [data-za="edit-box"]');
  const eb0 = await page.evaluate(() => window.viewer.boxEdit());
  assert.ok(Math.abs(eb0.angle + 70) < 1e-6, 'the zone: as the box was');
  // the wall's face where it is drawn now, clear of the Zones panel (the view fitted to the wall, then to the right)
  await page.evaluate(([a, b]) => window.viewer.fitBox(a, b), [lo.map((v, k) => (k === 0 ? v - 25 : v)), hi]);
  await page.waitForTimeout(100);
  const face2 = await page.evaluate((p) => window.viewer.project(p), onFace);
  assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName, face2), 'CANVAS', 'the face in sight');
  await page.mouse.click(...(await arrow('x', 'min', 'zone-box')).at);
  await page.click('#cut-move [data-a="align"]');
  assert.equal((await align()).edit, true);
  await page.mouse.move(face2[0], face2[1]);
  await page.waitForFunction(() => window.viewer.align()?.outline === true);
  await page.mouse.click(face2[0], face2[1]);
  // its x- side (away from the wall): the box turned the other way round (110°), so that side faces the wall and lies on it
  const eb = await page.evaluate(() => window.viewer.boxEdit());
  assert.ok(Math.abs(eb.angle - 110) < 1e-6, `turned so the side faces the wall: ${eb.angle}`);
  const d2 = [Math.cos(eb.angle * Math.PI / 180), 0, -Math.sin(eb.angle * Math.PI / 180)];
  assert.ok(Math.abs(eb.min[0] - (onFace[0] * d2[0] + onFace[2] * d2[2])) < 1e-4, `on the face: ${eb.min[0]}`);
  assert.ok(eb.max[0] - eb.min[0] > 1, 'not squeezed');
  assert.equal(await align(), null);
  assert.ok(await page.evaluate(() => window.viewer.boxEdit()), 'still editing the box');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Cut: a side dragged snaps to an edge square to it under the pointer (a slab\'s end seen from above, its end face out of sight), shown while dragged', async () => {
  const { page, errors } = await open();
  const slab = (await els(page)).find((e) => e.id === 100221);
  await selectById(page, slab.id);
  await page.click('#pick .pk-more[data-act="cut"]');
  await page.click('#pk-menu [data-scope="box"]');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  const c0 = await cutState(page);
  assert.equal(c0.boxAngle, 0);
  const cam = await page.evaluate(() => window.viewer.camera());
  // the slab's end away from the camera: its end face out of sight, its top face's edge there in sight
  const away = cam.position[0] < (slab.box[0][0] + slab.box[1][0]) / 2;
  const edgeX = away ? slab.box[1][0] : slab.box[0][0], side = away ? 'max' : 'min', k = away ? 1 : 0;
  // the pointer where the arrow's line (through the box's middle) is at that end: just under the top's edge
  const to = await page.evaluate((p) => window.viewer.project(p), [edgeX, (c0.box[0][1] + c0.box[1][1]) / 2, (c0.box[0][2] + c0.box[1][2]) / 2]);
  const h = (await page.evaluate(() => window.viewer.handles())).find((x) => x.kind === 'box' && x.axis === 'x' && x.side === side);
  await page.mouse.move(...h.at);
  await page.mouse.down();
  await page.mouse.move(to[0], to[1], { steps: 12 });
  const tip = await page.textContent('#cut-tip');
  const edge = await page.evaluate(() => window.viewer.snapEdge());
  await page.mouse.up();
  assert.match(tip, / · to an edge$/);
  assert.ok(edge && edge.every((p) => Math.abs(p[0] - edgeX) < 1e-4), `the edge shown: ${JSON.stringify(edge)}`);
  assert.ok(Math.abs(edge[0][2] - edge[1][2]) > 1 && Math.abs(edge[0][1] - slab.box[1][1]) < 1e-4, 'the top\'s edge across the arrow');
  const c = await cutState(page);
  assert.ok(Math.abs(c.box[k][0] - edgeX) < 1e-5, `on the edge: ${c.box[k][0]} vs ${edgeX}`);
  assert.deepEqual(c.boxSnug, [`x:${side}`], '1 mm past it, as a face');
  assert.equal(await page.evaluate(() => window.viewer.snapEdge()), null, 'no longer shown');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Cut: Fit to an element from an arrow\'s prompt: the side where the element clicked ends along the arrow; Esc leaves it', async () => {
  const { page, errors } = await open({ file: path.join(out, 'turned.html') });
  const all = await els(page);
  const wall = all.find((e) => e.id === 900102), col = all.find((e) => e.id === 900103);
  await selectById(page, col.id);
  await page.click('#pick .pk-more[data-act="cut"]');
  await page.click('#pk-menu [data-scope="box"]');
  await page.keyboard.press('Escape');
  const arrow = async (axis, side) => (await page.evaluate(() => window.viewer.handles())).find((h) => h.kind === 'box' && h.axis === axis && h.side === side);
  await page.evaluate(([a, b]) => window.viewer.fitBox(a, b), [col.box[0].map((v) => v - 0.6), col.box[1].map((v) => v + 0.6)]);
  await page.waitForTimeout(100);
  const project = (p) => page.evaluate((q) => window.viewer.project(q), p);
  let c;
  // Fit to an element: the x+ side out past the wall, then pulled in to where the wall ends
  await page.mouse.click(...(await arrow('x', 'max')).at);
  await page.keyboard.type('25');
  await page.keyboard.press('Enter');
  const lo = [0, 1, 2].map((i) => Math.min(col.box[0][i], wall.box[0][i]) - 2), hi = [0, 1, 2].map((i) => Math.max(col.box[1][i], wall.box[1][i]) + 2);
  await page.evaluate(([a, b]) => window.viewer.fitBox(a, b), [lo, hi]);
  await page.waitForTimeout(100);
  await page.mouse.click(...(await arrow('x', 'max')).at);
  assert.equal(await page.isVisible('#cut-move [data-a="fit"]'), true);
  await page.click('#cut-move [data-a="fit"]');
  assert.deepEqual(await page.evaluate(() => window.viewer.align()), { axis: 'x', side: 'max', edit: false, tip: 'Click an element: this side goes to where it ends · Esc: leave', outline: false, kind: 'fit' });
  const wc = await project([0, 1, 2].map((i) => (wall.box[0][i] + wall.box[1][i]) / 2));
  await page.mouse.move(wc[0], wc[1]);
  await page.waitForFunction(() => /^This side to where it ends: −/.test(window.viewer.align()?.tip ?? ''));
  await page.mouse.click(wc[0], wc[1]);
  assert.equal(await page.evaluate(() => window.viewer.align()), null);
  c = await cutState(page);
  assert.ok(Math.abs(c.box[1][0] - wall.box[1][0]) < 1e-5, `where the wall ends: ${c.box[1][0]} vs ${wall.box[1][0]}`);
  assert.ok(c.boxSnug.includes('x:max'), '1 mm past it');
  assert.equal(c.boxAngle, 0, 'no turn');
  // Esc leaves it waiting no more
  await page.mouse.click(...(await arrow('z', 'max')).at);
  await page.click('#cut-move [data-a="fit"]');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.viewer.align()), null);
  assert.deepEqual(await cutState(page), c);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Transparent rest: the cube shows what the filter, Isolate and the colour legend leave out as ghosts; Hide still hides', async () => {
  const { page, errors } = await open();
  const all = stats.elements;
  const summary = async () => {
    const e = await els(page);
    return { shown: e.filter((x) => x.shown).length, ghost: e.filter((x) => x.ghost).length };
  };
  assert.ok(await page.isHidden('#vis'), 'nothing left out: no bar');

  // a filter on walls: the bar shows; the cube is off, so the rest is hidden as before
  await page.click('#tb-filter');
  await setRule(page, 'Category', 'eq', 'Walls');
  const walls = stats.perCategory.Walls;
  assert.ok(await page.isVisible('#vis'));
  assert.equal(await page.textContent('#vis-text'), `Filter: ${walls} of ${all}`);
  assert.ok(await page.isHidden('#vis-all'), 'nothing hidden by hand: no Show all');
  assert.deepEqual(await summary(), { shown: walls, ghost: 0 });
  // the cube: the rest are ghosts, and the filter's own buttons say Ghost
  await page.click('#vis-ghost');
  assert.equal(await page.getAttribute('#vis-ghost', 'aria-pressed'), 'true');
  assert.deepEqual(await summary(), { shown: all, ghost: all - walls });
  assert.equal(await page.getAttribute('#f-mode [data-mode="ghost"]', 'aria-pressed'), 'true');
  assert.equal((await state(page)).resultMode, 'ghost');
  // the filter's Isolate turns it off again; its Ghost turns it on
  await page.click('#f-mode [data-mode="isolate"]');
  assert.equal(await page.getAttribute('#vis-ghost', 'aria-pressed'), 'false');
  assert.deepEqual(await summary(), { shown: walls, ghost: 0 });
  await page.click('#f-mode [data-mode="ghost"]');
  assert.equal(await page.getAttribute('#vis-ghost', 'aria-pressed'), 'true');
  // Hide matching hides, cube or not
  await page.click('#f-mode [data-mode="hide"]');
  assert.deepEqual(await summary(), { shown: all - walls, ghost: 0 });
  await page.click('#f-mode [data-mode="ghost"]');
  await page.click('#f-clear');
  assert.ok(await page.isHidden('#vis'));
  assert.deepEqual(await summary(), { shown: all, ghost: 0 });
  await page.click('#f-close');

  // Isolate by hand: the rest are ghosts that cannot be picked; Hide still hides
  const d = await clickModel(page);
  await page.click('#pick .pk-more[data-act="isolate"]');
  await page.click('#pk-menu [data-scope="category"]');
  const n = stats.perCategory[d.category];
  assert.deepEqual(await summary(), { shown: all, ghost: all - n });
  assert.equal(await page.textContent('#vis-text'), `Isolated: ${n} elements`);
  await page.click('#pk-hide');
  assert.deepEqual(await summary(), { shown: all - 1, ghost: all - n });
  assert.equal(await page.textContent('#vis-text'), `Isolated: ${n} elements · Hidden: 1 element`);
  // the cube off: the same as before it existed
  await page.click('#vis-ghost');
  assert.deepEqual(await summary(), { shown: n - 1, ghost: 0 });
  await page.click('#vis-ghost');
  await page.click('#vis-all');
  assert.deepEqual(await summary(), { shown: all, ghost: 0 });

  // colour by Mark: elements without a mark are ghosts with the cube on, grey without it
  const marked = data.filter((x) => x.mark).length;
  await page.click('#tb-colour');
  await page.click('#c-quick [data-field="Type"]');
  await page.fill('#c-field', 'Mark');
  assert.equal((await state(page)).colour.field, 'Mark');
  assert.deepEqual(await summary(), { shown: all, ghost: all - marked });
  assert.equal(await page.textContent('#vis-text'), 'Colour: Mark');
  await page.click('#vis-ghost');
  assert.deepEqual(await summary(), { shown: all, ghost: 0 });
  await page.click('#vis-ghost');
  // a legend row unticked: its elements are ghosts too, and come back when ticked
  const entries = (await state(page)).colour.entries;
  const first = entries[0].count;
  await page.locator('#c-legend input[data-entry="0"]').uncheck();
  assert.deepEqual(await summary(), { shown: all, ghost: all - marked + first });
  assert.equal((await state(page)).off, first);
  assert.equal(await page.textContent('#vis-text'), `Colour: Mark · Ghosts: ${first} element${first === 1 ? '' : 's'}`);
  await page.click('#vis-ghost');
  assert.deepEqual(await summary(), { shown: all - first, ghost: 0 }, 'cube off: the unticked row is hidden');
  await page.locator('#c-legend input[data-entry="0"]').check();
  assert.deepEqual(await summary(), { shown: all, ghost: 0 });
  // remembered for the next file opened in this browser
  await page.click('#vis-ghost');
  assert.equal(await page.evaluate(() => localStorage.getItem('rte-ghost')), '1');
  await page.reload();
  await page.waitForSelector('#status', { state: 'hidden' });
  assert.equal(await page.getAttribute('#vis-ghost', 'aria-pressed'), 'true');
  assert.deepEqual(errors(), []);
  await page.close();
});

// ---------- views ----------
const noPicker = () => { window.showSaveFilePicker = undefined; };   // headless: download instead of the save dialog

/** Everything a view restores, as the page reports it. */
async function viewState(page) {
  const s = await state(page);
  const e = await els(page);
  return {
    filterActive: s.filterActive, resultMode: s.resultMode, ghostRest: s.ghostRest,
    hidden: s.hidden, off: s.off, isolated: s.isolated, selected: s.selected,
    colour: s.colour && { field: s.colour.field, kind: s.colour.kind, entries: s.colour.entries },
    explode: { mode: s.explode.mode, amount: s.explode.amount },
    cuts: s.cuts,
    shown: e.map((x) => x.shown), ghost: e.map((x) => x.ghost), positions: e.map((x) => x.position),
    measures: (await page.evaluate(() => window.viewer.measures())).map(({ kind, d, points, info }) => ({ kind, d, points, info })),
    camera: await page.evaluate(() => window.viewer.camera()),
    qto: (await page.evaluate(() => window.viewer.qto())).open,
  };
}

/** Sets up a bit of everything: measurements, colour, explode, a turned box, a filter with the cube, a hidden and a selected wall, quantities, a camera. */
async function setUpEverything(page) {
  await page.click('#tb-measure');   // docked beside the view: the view is narrower now
  const box = await page.locator('#viewport canvas').boundingBox();
  const at = [box.x + box.width * 0.42, box.y + box.height / 2];
  await page.click('#m-mode [data-mode="point"]');
  await page.mouse.click(...at);
  await page.click('#m-mode [data-mode="laser"]');
  await page.mouse.click(...at);
  assert.equal((await page.evaluate(() => window.viewer.measures())).length, 2, 'a position and a laser');
  await page.click('#m-close');
  await page.click('#tb-colour');
  await page.click('#c-quick [data-field="Type"]');
  await page.click('#c-close');
  await page.click('#tb-explode');
  await page.locator('#explode-amount').fill('40');
  const column = (await els(page)).find((e) => e.category === 'Structural Columns');
  await selectById(page, column.id);
  await page.click('#pick .pk-more[data-act="cut"]');
  await page.click('#pk-menu [data-scope="box"]');
  await cutsOpen(page);
  await page.fill('#cut-list li[data-id="box"] input[type="number"]', '15');
  await page.evaluate(() => document.activeElement.blur());
  await page.click('#tb-filter');   // back from the Cuts panel
  await setRule(page, 'Category', 'eq', 'Walls');
  await page.click('#vis-ghost');
  await page.locator('#f-list button[data-i]').nth(0).click();
  await page.click('#pk-hide');
  await page.locator('#f-list button[data-i]').nth(1).click();
  await page.click('#tb-qto');
  await page.evaluate(() => window.viewer.fitBox([-12, 0, -9], [14, 9, 11]));
  const s = await viewState(page);
  assert.ok(s.filterActive && s.ghostRest && s.colour && s.cuts.box && s.explode.amount === 0.4 && s.hidden === 1 && s.selected && s.qto);
  return s;
}

test('Views: a saved view brings everything back; Whole model clears it; Update and Delete', async () => {
  const { page, errors } = await open({ init: noPicker });
  const before = await setUpEverything(page);
  await page.click('#tb-views');
  await page.fill('#v-name', 'Walls, cut');
  await page.press('#v-name', 'Enter');
  let list = await page.evaluate(() => window.viewer.views());
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'Walls, cut');
  assert.equal(list[0].summary, 'filter · colour: Type · hidden · box · exploded · 2 measures · quantities');
  assert.equal(await page.textContent('#tb-views-n'), '1');
  assert.match(await page.textContent('#v-note'), /not in the file yet/);

  // the whole model: nothing filtered, coloured, hidden, cut, exploded or measured
  await page.click('#v-home');
  const home = await viewState(page);
  assert.deepEqual([home.filterActive, home.colour, home.hidden, home.isolated, home.cuts.box, home.cuts.planes.length, home.explode.amount, home.measures.length, home.selected],
    [false, null, 0, null, null, 0, 0, 0, null]);
  assert.ok(home.shown.every(Boolean) && !home.ghost.some(Boolean));

  // the view again: exactly as it was
  await page.click('#v-list [data-a="go"]');
  assert.deepEqual(await viewState(page), before);
  assert.equal(await page.getAttribute('#v-list li', 'aria-current'), 'true');

  // Update takes what is shown now; a view saved under the same name replaces it
  await page.click('#v-home');
  await page.click('#v-list [data-a="update"]');
  assert.equal((await page.evaluate(() => window.viewer.views()))[0].summary, 'quantities');
  await page.fill('#v-name', 'Walls, cut');
  await page.press('#v-name', 'Enter');
  assert.equal((await page.evaluate(() => window.viewer.views())).length, 1);
  // an unnamed view gets a number; Delete removes it
  await page.press('#v-name', 'Enter');
  list = await page.evaluate(() => window.viewer.views());
  assert.deepEqual(list.map((v) => v.name), ['Walls, cut', 'View 2']);
  await page.click('#v-list li:nth-child(2) [data-a="remove"]');
  assert.deepEqual((await page.evaluate(() => window.viewer.views())).map((v) => v.name), ['Walls, cut']);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Views: Save file writes a page that opens as it was left, with its views; saving that copy again keeps them', async () => {
  const first = await open({ init: noPicker });
  const before = await setUpEverything(first.page);
  await first.page.click('#tb-views');
  await first.page.fill('#v-name', 'Walls, cut');
  await first.page.press('#v-name', 'Enter');
  const [dl] = await Promise.all([first.page.waitForEvent('download'), first.page.click('#v-file')]);
  assert.equal(dl.suggestedFilename(), 'synthetic.html', 'the same name as the file');
  const saved = path.join(out, 'views-saved.html');
  await dl.saveAs(saved);
  await first.page.waitForFunction(() => /^Saved at/.test(document.querySelector('#v-note').textContent));
  assert.deepEqual(first.errors(), []);
  await first.page.close();

  // one model, one views block; the model is the same .glb
  const text = fs.readFileSync(saved, 'utf8');
  // (the page's own code has these tags' text too: count the ones with data after them)
  assert.equal(text.match(/<script (id="model-glb"|data-model)[^>]*>H4sI/g).length, 1);
  assert.equal(text.match(/<script id="ifc-engine-(js|wasm)"[^>]*>H4sI/g).length, 2, 'the IFC engine, once');
  assert.equal(text.match(/<script id="rte-views" type="application\/json">{/g).length, 1);
  assert.ok(text.startsWith('<!doctype html>'));
  // views name elements by their Element key: the file's entry and the element's UniqueId
  const open1 = '<script id="rte-views" type="application/json">';
  const at = text.indexOf(`${open1}{`) + open1.length;   // the block, not the page's own code
  const block = JSON.parse(text.slice(at, text.indexOf('</script>', at)));
  assert.equal(block.version, 2);
  const keys = new Set(data.map((d) => `m1/${d.uniqueId}`));
  assert.ok(keys.has(block.start.selected), `the selected element by key: ${block.start.selected}`);
  assert.ok(block.start.hidden.length === 1 && keys.has(block.start.hidden[0]), 'the hidden element by key');
  assert.ok(block.start.measures.length && block.start.measures.every((m) => m.anchors.every((a) => a.k === null || keys.has(a.k))),
    'measurements are anchored by key');

  // the copy opens as it was left, with the view listed and the Views card open
  const second = await open({ file: saved, init: noPicker });
  assert.deepEqual(await viewState(second.page), before);
  assert.deepEqual((await second.page.evaluate(() => window.viewer.views())).map((v) => v.name), ['Walls, cut']);
  assert.ok(await second.page.isVisible('#views'));
  assert.doesNotMatch(await second.page.textContent('#v-note'), /not in the file yet/);
  // its view works, and its own Save file keeps the views and adds new ones
  await second.page.click('#v-home');
  await second.page.press('#v-name', 'Enter');
  const [dl2] = await Promise.all([second.page.waitForEvent('download'), second.page.click('#v-file')]);
  const again = path.join(out, 'views-saved-again.html');
  await dl2.saveAs(again);
  await second.page.waitForFunction(() => /^Saved at/.test(document.querySelector('#v-note').textContent));
  assert.deepEqual(second.errors(), []);
  await second.page.close();

  const third = await open({ file: again, init: noPicker });
  assert.deepEqual((await third.page.evaluate(() => window.viewer.views())).map((v) => v.name), ['Walls, cut', 'View 2']);
  const home = await viewState(third.page);
  assert.deepEqual([home.filterActive, home.cuts.box, home.measures.length, home.explode.amount], [false, null, 0, 0], 'it opens as the whole model, as it was left');
  await third.page.click('#v-list li:first-child [data-a="go"]');
  assert.deepEqual(await viewState(third.page), before);
  // the model is the same .glb as the exported one
  const [dlGlb] = await Promise.all([third.page.waitForEvent('download'), third.page.click('#tb-download')]);
  assert.ok(fs.readFileSync(await dlGlb.path()).equals(glb), 'the .glb inside is unchanged');
  assert.deepEqual(third.errors(), []);
  await third.page.close();
});

// ---------- several selected: the Selection ----------
/**
 * Spots on one row across the middle of the canvas, each over a different element, found with
 * plain clicks: [{ x, y, id }]. One row: the Hide / Isolate bar stands above the clicked point,
 * so it never covers another spot. Esc after.
 */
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
/** A spot on the canvas with nothing under it. */
async function emptySpot(page) {
  const box = await page.locator('#viewport canvas').boundingBox();
  const x = box.x + box.width * 0.5, y = box.y + box.height - 12;
  assert.ok(await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.tagName === 'CANVAS', [x, y]));
  return { x, y, id: null };
}
/** A click at spot s, with a modifier key held ('Control', 'Shift') or none. */
async function clickAt(page, s, key) {
  if (key) await page.keyboard.down(key);
  await page.mouse.click(s.x, s.y);
  if (key) await page.keyboard.up(key);
}
const selection = async (page) => (await state(page)).selection;

test('several selected: Ctrl+click adds, again or Shift+click takes out, a click selects one; Ctrl+click on nothing keeps them, Esc clears', async () => {
  const { page, errors } = await open();
  const [a, b, c] = await spots(page, 3);
  const empty = await emptySpot(page);
  await clickAt(page, a);
  await clickAt(page, b, 'Control');
  await clickAt(page, c, 'Control');
  assert.deepEqual(await selection(page), [a.id, b.id, c.id]);
  assert.equal((await state(page)).selected, c.id, 'the one picked last is current');
  assert.equal(await page.textContent('#panel .idrow code'), String(c.id), 'the inspect panel shows it');
  assert.ok(await page.isVisible('#pick'));
  await clickAt(page, empty, 'Control');
  await clickAt(page, empty, 'Shift');
  assert.deepEqual(await selection(page), [a.id, b.id, c.id], 'Ctrl+click or Shift+click on nothing keeps them');
  await clickAt(page, b, 'Shift');
  assert.deepEqual(await selection(page), [a.id, c.id]);
  await clickAt(page, b, 'Shift');
  assert.deepEqual(await selection(page), [a.id, c.id], 'Shift+click on one not selected does nothing');
  await clickAt(page, c, 'Control');
  assert.deepEqual(await selection(page), [a.id], 'Ctrl+click on a selected one takes it out');
  assert.equal(await page.textContent('#panel .idrow code'), String(a.id), 'the one picked before it is current');
  await clickAt(page, b, 'Control');
  await clickAt(page, c);
  assert.deepEqual(await selection(page), [c.id], 'a plain click selects only that one');
  await clickAt(page, a, 'Control');
  await page.keyboard.press('Escape');
  assert.deepEqual(await selection(page), [], 'Esc clears them all');
  assert.ok(await page.isHidden('#panel'));
  await clickAt(page, a);
  await clickAt(page, b, 'Control');
  await clickAt(page, empty);
  assert.deepEqual(await selection(page), [], 'a click on nothing clears them all');

  // the filter's list: Ctrl+click adds a row, Shift+click takes one out; every selected row is marked
  await page.click('#tb-filter');
  const rows = page.locator('#f-list button[data-i]');
  const ids = [];
  for (const k of [0, 2, 4]) ids.push(Number(await rows.nth(k).locator('code').textContent()));
  await rows.nth(0).click();
  await rows.nth(2).click({ modifiers: ['Control'] });
  await rows.nth(4).click({ modifiers: ['Control'] });
  assert.deepEqual(await selection(page), ids);
  assert.deepEqual(await page.$$eval('#f-list button[aria-current="true"] code', (l) => l.map((x) => Number(x.textContent))), ids);
  await rows.nth(2).click({ modifiers: ['Shift'] });
  assert.deepEqual(await selection(page), [ids[0], ids[2]]);
  assert.equal(await page.locator('#f-list button[aria-current="true"]').count(), 2);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('several selected: Hide, Isolate and their ▼ menus, the keys, Box cut and F act on all of them', async () => {
  const { page, errors } = await open();
  const [a, b, c] = await spots(page, 3);
  const three = [a.id, b.id, c.id];
  const pickThree = async () => {
    await clickAt(page, a);
    await clickAt(page, b, 'Control');
    await clickAt(page, c, 'Control');
    assert.deepEqual(await selection(page), three);
  };
  const shownIds = async () => (await els(page)).filter((e) => e.shown).map((e) => e.id).sort();

  await pickThree();
  await page.click('#pk-hide');
  let s = await state(page);
  assert.equal(s.hidden, 3);
  assert.deepEqual(s.selection, [], 'hidden: no longer selected');
  const shownNow = new Map((await els(page)).map((e) => [e.id, e.shown]));
  assert.ok(three.every((id) => shownNow.get(id) === false), 'all three hidden');
  assert.equal(await shownCount(page), stats.elements - 3);
  await page.click('#vis-undo');

  // ▼ Isolate: these elements, or what shares a category with any of them
  await pickThree();
  await page.click('#pick .pk-more[data-act="isolate"]');
  assert.match(await page.textContent('#pk-menu [data-scope="element"]'), /^These elements3$/);
  assert.equal(await page.locator('#pk-menu [data-scope="file"]').count(), 0, 'one file: no Same file');
  const cats = new Set(three.map((id) => byId(id).category));
  const inCats = data.filter((d) => cats.has(d.category)).length;
  assert.equal(await page.textContent('#pk-menu [data-scope="category"] .n'), String(inCats));
  await page.click('#pk-menu [data-scope="category"]');
  s = await state(page);
  assert.equal(s.isolated, inCats);
  assert.deepEqual(s.selection, three, 'isolated: still selected');
  await page.click('#vis-all');
  // Isolate on the bar, then HH and HI
  await page.click('#pk-isolate');
  assert.deepEqual(await shownIds(), [...three].sort());
  await page.keyboard.press('h'); await page.keyboard.press('r');
  await page.keyboard.press('h'); await page.keyboard.press('i');
  assert.deepEqual(await shownIds(), [...three].sort(), 'HI isolates all three');
  await page.keyboard.press('h'); await page.keyboard.press('h');
  assert.equal(await shownCount(page), 0, 'HH hides all three');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.equal(await shownCount(page), stats.elements);

  // two columns from the list: Box cut is one box around both; F fits both
  const all = await els(page);
  await page.click('#tb-filter');
  const listed = await page.$$eval('#f-list button[data-i]', (l) => l.map((x) => Number(x.dataset.i)));
  const [p, q] = listed.filter((i) => all[i].category === 'Structural Columns' && all[i].shown)
    .sort((i, j) => all[i].box[0][0] - all[j].box[0][0]).filter((_, k, l) => k === 0 || k === l.length - 1);
  await page.click(`#f-list button[data-i="${p}"]`);
  await page.click(`#f-list button[data-i="${q}"]`, { modifiers: ['Control'] });
  assert.deepEqual(await selection(page), [all[p].id, all[q].id]);
  await page.click('#tb-filter');
  // F: both in view, nearer than the whole model
  await page.evaluate(() => window.viewer.fitBox([500, 500, 500], [501, 501, 501]));
  await page.keyboard.press('f');
  const canvas = await page.locator('#viewport canvas').boundingBox();
  for (const i of [p, q]) {
    const [x, y] = await page.evaluate((id) => window.viewer.screenPoint(id), all[i].id);
    assert.ok(x >= canvas.x && x <= canvas.x + canvas.width && y >= canvas.y && y <= canvas.y + canvas.height, `column ${all[i].id} in view`);
  }
  const dist = (cam) => Math.hypot(...cam.position.map((v, k) => v - cam.target[k]));
  const near = dist(await page.evaluate(() => window.viewer.camera()));
  await page.click('#pick .pk-more[data-act="cut"]');
  await page.click('#pk-menu [data-scope="box"]');
  // every corner of both columns (square to the axes: their box corners are corners of the
  // columns) is in the box, in its own frame: turned back about the vertical by its angle
  const cut = (await state(page)).cuts;
  const t = (cut.boxAngle * Math.PI) / 180, cos = Math.cos(t), sin = Math.sin(t);
  for (const i of [p, q]) {
    const [lo, hi] = all[i].box;
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) {
      const v = [x * cos - z * sin, y, x * sin + z * cos];
      for (let k = 0; k < 3; k++) assert.ok(v[k] > cut.box[0][k] && v[k] < cut.box[1][k], `column ${all[i].id}: corner in the box on axis ${k}`);
    }
  }
  await page.keyboard.press('Escape');
  await page.keyboard.press('f');
  assert.ok(dist(await page.evaluate(() => window.viewer.camera())) > near, 'F with nothing selected fits the whole model');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('several selected: a view keeps them, Save file too; a view with one selected (as saved before) still opens', async () => {
  const first = await open({ init: noPicker });
  const [a, b, c] = await spots(first.page, 3);
  const three = [a.id, b.id, c.id];
  await clickAt(first.page, a);
  await clickAt(first.page, b, 'Control');
  await clickAt(first.page, c, 'Control');
  await first.page.click('#tb-views');
  await first.page.fill('#v-name', 'Three');
  await first.page.press('#v-name', 'Enter');
  await first.page.evaluate(() => document.activeElement.blur());
  await first.page.keyboard.press('Escape');
  assert.deepEqual(await selection(first.page), []);
  await first.page.click('#v-list [data-a="go"]');
  assert.deepEqual(await selection(first.page), three, 'the view selects all three, the last current');
  assert.equal((await state(first.page)).selected, c.id);
  const [dl] = await Promise.all([first.page.waitForEvent('download'), first.page.click('#v-file')]);
  const saved = path.join(out, 'views-three-selected.html');
  await dl.saveAs(saved);
  assert.deepEqual(first.errors(), []);
  await first.page.close();

  const text = fs.readFileSync(saved, 'utf8');
  const open1 = '<script id="rte-views" type="application/json">';
  const at = text.indexOf(`${open1}{`) + open1.length;
  const end = text.indexOf('</script>', at);
  const block = JSON.parse(text.slice(at, end));
  const keyOf = (id) => `m1/${byId(id).uniqueId}`;
  assert.deepEqual(block.start.selected, three.map(keyOf), 'saved as their Element keys');
  const second = await open({ file: saved });
  assert.deepEqual(await selection(second.page), three, 'the copy opens with all three selected');
  await second.page.close();

  // a page saved before several could be selected names one element
  block.start.selected = keyOf(b.id);
  block.views[0].state.selected = keyOf(a.id);
  const older = path.join(out, 'views-one-selected.html');
  fs.writeFileSync(older, text.slice(0, at) + JSON.stringify(block) + text.slice(end));
  const third = await open({ file: older });
  assert.deepEqual(await selection(third.page), [b.id]);
  await third.page.click('#v-list [data-a="go"]');
  assert.deepEqual(await selection(third.page), [a.id]);
  assert.deepEqual(third.errors(), []);
  await third.page.close();
});

test('several selected: the inspect panel lists them with their total volume; a name shows its properties, × takes one out; Copy IDs', async () => {
  const { page, errors } = await open({
    init: () => {
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copied.push(t); } } });
    },
  });
  const [a, b, c] = await spots(page, 3);
  await clickAt(page, a);
  assert.ok(await page.isHidden('#panel .msel'), 'one selected: no list');
  await clickAt(page, b, 'Control');
  await clickAt(page, c, 'Control');
  assert.match(await page.textContent('#panel .msel-head'), /^3 elements selected/);
  const total = [a, b, c].reduce((t, x) => t + (byId(x.id).volume_m3 ?? 0), 0);
  const shownTotal = Number((await page.textContent('#panel .msel-head .vol')).match(/([\d,.]+) m³/)[1].replace(/,/g, ''));
  assert.ok(Math.abs(shownTotal - total) < 0.0006, `total volume ${shownTotal} vs ${total}`);
  const rows = async () => page.$$eval('#panel .msel-list li', (l) => l.map((li) => [Number(li.dataset.id), li.getAttribute('aria-current') === 'true']));
  assert.deepEqual(await rows(), [[a.id, false], [b.id, false], [c.id, true]], 'in the order picked, the current one marked');
  assert.equal(await page.textContent('#panel .idrow code'), String(c.id));
  // a name: its properties below; the rows stay where they are
  await page.click(`#panel .msel-list li[data-id="${a.id}"] .msel-pick`);
  assert.deepEqual(await rows(), [[a.id, true], [b.id, false], [c.id, false]]);
  assert.equal(await page.textContent('#panel .idrow code'), String(a.id));
  assert.equal((await state(page)).selected, a.id);
  assert.deepEqual(await selection(page), [a.id, b.id, c.id]);
  const keyOf = (id) => `m1/${byId(id).uniqueId}`;
  assert.deepEqual((await page.evaluate(() => window.viewer.capture())).selected, [b.id, c.id, a.id].map(keyOf),
    'a view saves the current one last: it is current again');
  // ×: out of the Selection; the last one left gets the usual panel
  await page.click(`#panel .msel-list li[data-id="${b.id}"] .msel-drop`);
  assert.deepEqual(await selection(page), [a.id, c.id]);
  assert.equal((await state(page)).selected, a.id, 'the current one stays');
  await page.click(`#panel .msel-list li[data-id="${a.id}"] .msel-drop`);
  assert.deepEqual(await selection(page), [c.id]);
  assert.ok(await page.isHidden('#panel .msel'));
  assert.equal(await page.textContent('#panel .idrow code'), String(c.id));

  // Copy IDs: for Revit's Select by ID, elements of linked models left out
  const all = await els(page);
  await page.click('#tb-filter');
  const listed = await page.$$eval('#f-list button[data-i]', (l) => l.map((x) => Number(x.dataset.i)));
  const linked = listed.find((i) => all[i].link);
  const [p, q] = listed.filter((i) => !all[i].link);
  await page.click(`#f-list button[data-i="${p}"]`);
  await page.click(`#f-list button[data-i="${linked}"]`, { modifiers: ['Control'] });
  await page.click(`#f-list button[data-i="${q}"]`, { modifiers: ['Control'] });
  await page.click('#copy-ids');
  assert.equal((await page.evaluate(() => window.__copied)).at(-1), `${all[p].id},${all[q].id}`);
  assert.equal(await page.textContent('#copy-ids span'), 'Copied 2 IDs');
  assert.match(await page.getAttribute('#copy-ids', 'title'), /^1 element from a linked model, an IFC file or a drawing was left out/);
  assert.deepEqual(errors(), []);
  await page.close();
});

// ---------- measure ----------
/** Screen point a few pixels inside a corner of an element's top face, towards the face centre. */
async function nearCorner(page, corner, centre) {
  const [c, m] = await Promise.all([corner, centre].map((p) => page.evaluate((q) => window.viewer.project(q), p)));
  const d = Math.hypot(m[0] - c[0], m[1] - c[1]);
  return [c[0] + ((m[0] - c[0]) / d) * 5, c[1] + ((m[1] - c[1]) / d) * 5];
}
const topCorners = (e) => {
  const [lo, hi] = e.box;
  return { a: [lo[0], hi[1], hi[2]], b: [hi[0], hi[1], hi[2]], centre: [(lo[0] + hi[0]) / 2, hi[1], (lo[2] + hi[2]) / 2] };
};
const near = (a, b, eps = 1e-4) => a.every((v, i) => Math.abs(v - b[i]) < eps);
// the roof slab nearest the viewer, on the right: clear of the cards on the left, also when exploded
const frontRoof = (all) => all.filter((e) => e.category === 'Roofs')
  .sort((p, q) => q.box[1][2] - p.box[1][2] || q.box[0][0] - p.box[0][0])[0];

test('Measure: point to point snaps to corners; the numbers stay real while exploded', async () => {
  const { page, errors } = await open();
  const roof = frontRoof(await els(page));
  let { a, b, centre } = topCorners(roof);
  await page.click('#tb-measure');
  assert.equal((await state(page)).measure.active, true);
  assert.equal(await page.getAttribute('#m-mode [data-mode="distance"]', 'aria-pressed'), 'true');

  const measureCorners = async () => {
    const p = await nearCorner(page, a, centre), q = await nearCorner(page, b, centre);
    await page.mouse.click(...p);
    assert.equal((await state(page)).measure.first, true);
    await page.mouse.move(q[0], q[1] + 1);
    await page.mouse.move(...q);
    await page.waitForSelector('.mlabel.live');
    await page.mouse.click(...q);
    return (await page.evaluate(() => window.viewer.measures())).at(-1);
  };
  let m = await measureCorners();
  assert.equal(m.kind, 'distance');
  const ra = await page.evaluate((p) => window.viewer.toRevit(p), a);
  const rb = await page.evaluate((p) => window.viewer.toRevit(p), b);
  assert.ok(near(m.points[0], ra) && near(m.points[1], rb), `snapped to the corners: ${m.points}`);
  assert.ok(Math.abs(m.d - 10) < 1e-6, `one bay: ${m.d}`);
  assert.equal(m.text.title, '10.000 m');
  assert.equal(m.text.detail, 'ΔX 10.000 · ΔY 0.000 · ΔZ 0.000');
  assert.equal(await page.locator('#m-list li').count(), 1);
  assert.equal(await page.textContent('#m-axes'), 'ΔX ΔY ΔZ are along the project\'s axes.');
  assert.ok(await page.isVisible('#m-axes'), 'which axes, once under the list');
  assert.equal(await page.locator('.mlabel.live').count(), 0, 'no rubber band after the second point');
  // in millimetres (Settings): the list and the label on the model written again
  const lengthIn = async (u) => {
    await page.click('#settings-toggle');
    await page.selectOption('#set-units select[data-kind="length"][data-what="unit"]', u);
    await page.click('#settings-toggle');
  };
  await lengthIn('mm');
  assert.equal(await page.textContent('#m-list li .mt b'), '10,000 mm');
  assert.equal(await page.textContent('#m-list li .mt span'), 'ΔX 10,000 · ΔY 0 · ΔZ 0');
  assert.deepEqual(await page.$$eval('.mlabel', (l) => l.map((x) => x.textContent)), ['10,000 mm']);
  await lengthIn('m');
  assert.deepEqual(await page.$$eval('.mlabel', (l) => l.map((x) => x.textContent)), ['10.000 m']);

  // explode: the roof rises, its corners are picked where they are drawn, the numbers stay the same
  await page.click('#tb-explode');
  await page.click('#explode-mode [data-mode="vertical"]');
  await page.fill('#explode-amount', '40');
  await page.click('#tb-explode');
  await page.click('#fit');
  await page.waitForTimeout(700);
  if (await page.isHidden('#measure')) await page.click('#tb-measure');
  assert.equal((await state(page)).measure.active, true);
  const moved = (await els(page)).find((e) => e.id === roof.id);
  assert.ok(moved.box[1][1] > roof.box[1][1] + 1, 'the roof was moved up');
  ({ a, b, centre } = topCorners(moved));
  m = await measureCorners();
  assert.ok(near(m.points[0], ra) && near(m.points[1], rb), 'Revit coordinates of the unexploded corners');
  assert.ok(Math.abs(m.d - 10) < 1e-6);

  // Esc drops a first point, then stops measuring
  await page.mouse.click(...(await nearCorner(page, a, centre)));
  assert.equal((await state(page)).measure.first, true);
  await page.keyboard.press('Escape');
  assert.deepEqual([(await state(page)).measure.first, (await state(page)).measure.active], [false, true]);
  await page.keyboard.press('Escape');
  assert.equal((await state(page)).measure.active, false);
  assert.ok(await page.isHidden('#measure'));
  // the measurements stay on screen
  assert.equal(await page.locator('#marks .mlabel').count(), 2);
  await page.click('#tb-measure');
  await page.click('#m-clear');
  assert.equal((await page.evaluate(() => window.viewer.measures())).length, 0);
  assert.equal(await page.locator('#marks .mlabel').count(), 0);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Measure: position marker gives survey coordinates', async () => {
  const { page, errors } = await open();
  const roof = frontRoof(await els(page));
  const { a, centre } = topCorners(roof);
  await page.click('#tb-measure');
  await page.click('#m-mode [data-mode="point"]');
  await page.mouse.click(...(await nearCorner(page, a, centre)));
  const p = (await page.evaluate(() => window.viewer.measures()))[0];
  assert.equal(p.kind, 'point');
  // Revit internal: the synthetic building's grid, 11985 + 10 k and 7985 + 10 k; roof top at 16 m
  assert.ok([11985, 11995, 12005, 12015].some((x) => Math.abs(p.at[0] - x) < 1e-4), `X ${p.at[0]}`);
  assert.ok([7985, 7995, 8005, 8015].some((y) => Math.abs(p.at[1] - y) < 1e-4), `Y ${p.at[1]}`);
  assert.ok(Math.abs(p.at[2] - 16) < 1e-4, `Z ${p.at[2]}`);
  // survey: the model's shared coordinates put the internal origin at E 6 600 000, N 4 700 000, 100 m
  assert.ok(near(p.survey, [6600000 + p.at[0], 4700000 + p.at[1], 100 + p.at[2]]), `survey ${p.survey}`);
  assert.match(await page.textContent('#marks .mpos'), /^E 6,61\d,\d{3}\.\d{3}\nN 4,70\d,\d{3}\.\d{3}\nZ 116\.000$/);
  assert.equal(p.text.title, 'Position (survey)');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Measure: the laser measures along the clicked surface to its edges, its thickness and the clear distance', async () => {
  const { page, errors } = await open();
  const all = await els(page);
  // hide the roofs: the top floor slabs are open to the sky
  await selectById(page, frontRoof(all).id);
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('h');
  await page.keyboard.press('c');
  assert.equal((await els(page)).filter((e) => e.category === 'Roofs' && e.shown).length, 0);
  await page.click('#fit');
  await page.waitForTimeout(700);
  await page.click('#tb-measure');
  await page.click('#m-mode [data-mode="laser"]');
  const lasers = async () => (await page.evaluate(() => window.viewer.measures())).filter((m) => m.kind === 'laser');

  // a top floor slab, clicked in the middle of its top: 10 × 10 m, 30 cm thick, nothing above
  const floorTop = Math.max(...all.filter((x) => x.category === 'Floors').map((x) => x.box[1][1]));
  const floors = all.filter((e) => e.category === 'Floors' && Math.abs(e.box[1][1] - floorTop) < 1e-4);
  let laser = null;
  for (const f of floors) {
    const mid = [(f.box[0][0] + f.box[1][0]) / 2, f.box[1][1], (f.box[0][2] + f.box[1][2]) / 2];
    await page.mouse.click(...(await page.evaluate((q) => window.viewer.project(q), mid)));
    laser = (await lasers()).at(-1);
    if (laser && Math.abs(laser.origin[2] - 12) < 1e-4) break;
    laser = null;
  }
  assert.ok(laser, 'a laser from the top of a top floor slab');
  const { along, thickness, clear } = laser.info;
  assert.deepEqual(along.map((x) => x.name), ['length', 'width']);
  for (const x of along) assert.ok(Math.abs(x.span - 10) < 1e-4, `${x.name} across the slab: ${x.span}`);
  assert.ok(Math.abs(thickness - 0.3) < 1e-4, `thickness ${thickness}`);
  assert.equal(clear, null, 'roofs hidden: nothing above');
  // the ends along the slab are drawn on its top face, at its edges
  const ends = laser.points.slice(1).filter((q) => Math.abs(q[2] - 12) < 1e-4);
  assert.equal(ends.length, 4);
  assert.match(laser.text.detail, /^length 10\.000 · width 10\.000 · thickness 0\.300 · clear — m$/);

  // a wall on the west side, clicked in the middle of its outer face: 25 cm thick, 3.70 m high,
  // 9.50 m between the columns at its ends, nothing in front
  const wall = all.filter((e) => e.category === 'Walls' && Math.abs(e.box[0][0] - Math.min(...all.map((x) => x.box[0][0]))) < 1e-4)
    .sort((p, q) => q.box[1][1] - p.box[1][1])[0];
  const face = [wall.box[0][0], (wall.box[0][1] + wall.box[1][1]) / 2, (wall.box[0][2] + wall.box[1][2]) / 2];
  await page.mouse.click(...(await page.evaluate((q) => window.viewer.project(q), face)));
  const w = (await lasers()).at(-1);
  assert.notEqual(w, laser, 'a second laser');
  assert.deepEqual(w.info.along.map((x) => x.name), ['length', 'height']);
  assert.ok(Math.abs(w.info.thickness - 0.25) < 1e-4, `wall thickness ${w.info.thickness}`);
  assert.ok(Math.abs(w.info.along[1].span - 3.7) < 1e-4, `wall height ${w.info.along[1].span}`);
  assert.ok(Math.abs(w.info.along[0].span - 9.5) < 1e-4, `between the columns ${w.info.along[0].span}`);
  assert.equal(w.info.clear, null);
  // one total per direction on screen
  assert.ok(await page.locator('#marks .mlabel', { hasText: /^width 10.000$/ }).count() >= 1);

  // the footing turned 25° to the grid: measured along its own sides, 3 x 1.5 m, 1.2 m deep
  const pad = all.find((e) => e.id === 700100);
  const top = [(pad.box[0][0] + pad.box[1][0]) / 2, pad.box[1][1], (pad.box[0][2] + pad.box[1][2]) / 2];
  await page.mouse.click(...(await page.evaluate((q) => window.viewer.project(q), top)));
  const r = (await lasers()).at(-1);
  assert.deepEqual(r.info.along.map((x) => x.name), ['length', 'width']);
  assert.ok(Math.abs(r.info.along[0].span - 3) < 1e-4, `length ${r.info.along[0].span}`);
  assert.ok(Math.abs(r.info.along[1].span - 1.5) < 1e-4, `width ${r.info.along[1].span}`);
  assert.ok(Math.abs(r.info.thickness - 1.2) < 1e-4, `thickness ${r.info.thickness}`);
  assert.equal(await page.locator('#m-list li').count(), (await lasers()).length, 'one row per laser');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Measure: the laser along a surface stops at an element standing on it; the element isolated, it goes to its own edges', async () => {
  const { page, errors } = await open();
  const all = await els(page);
  // hide the roofs: the top floor's slabs open to the sky, with tables standing on them
  await selectById(page, frontRoof(all).id);
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('h');
  await page.keyboard.press('c');
  await page.click('#fit');
  await page.waitForTimeout(700);
  const laserMode = async () => {
    await page.click('#tb-measure');
    await page.click('#m-mode [data-mode="laser"]');
  };
  await laserMode();
  const lastLaser = async () => (await page.evaluate(() => window.viewer.measures())).filter((m) => m.kind === 'laser').at(-1);
  const top = Math.max(...all.filter((x) => x.category === 'Floors').map((x) => x.box[1][1]));
  const on = (e, s) => e.box[0][0] >= s.box[0][0] - 1e-6 && e.box[1][0] <= s.box[1][0] + 1e-6 && e.box[0][2] >= s.box[0][2] - 1e-6 && e.box[1][2] <= s.box[1][2] + 1e-6;
  /** The laser from point P (viewer space) of the top face, if the click lands there. */
  const laserAt = async (P) => {
    await page.mouse.click(...(await page.evaluate((q) => window.viewer.project(q), P)));
    const l = await lastLaser();
    const want = await page.evaluate((q) => window.viewer.toRevit(q), P);
    return l && l.origin.every((v, k) => Math.abs(v - want[k]) < 1e-3) ? l : null;
  };
  // a top floor slab with two tables side by side along x, clicked half way between them
  let found = null;
  for (const s of all.filter((e) => e.category === 'Floors' && Math.abs(e.box[1][1] - top) < 1e-4)) {
    const tables = all.filter((e) => e.type === 'Sto 120x80' && Math.abs(e.box[0][1] - top) < 1e-4 && on(e, s))
      .sort((p, q) => p.box[0][0] - q.box[0][0]);
    for (let i = 0; i + 1 < tables.length && !found; i++) {
      const [t1, t2] = [tables[i], tables[i + 1]];
      if (Math.abs(t1.box[0][2] - t2.box[0][2]) > 1e-6) continue;   // in one row
      const P = [(t1.box[1][0] + t2.box[0][0]) / 2, top, (t1.box[0][2] + t1.box[1][2]) / 2];
      const l = await laserAt(P);
      if (l) found = { s, gap: t2.box[0][0] - t1.box[1][0], P, laser: l };
    }
    if (found) break;
  }
  assert.ok(found, 'a laser from between two tables on a top floor slab');
  const spans = (l) => l.info.along.map((x) => x.span);
  assert.ok(found.gap > 1 && found.gap < 9, `the tables ${found.gap} m apart`);
  assert.ok(spans(found.laser).some((d) => Math.abs(d - found.gap) < 1e-4), `along x, from table to table (${found.gap} m): ${spans(found.laser)}`);
  assert.ok(Math.abs(found.laser.info.thickness - 0.3) < 1e-4, 'the slab\'s thickness as before');
  // its ends are on the slab's top, at the tables' sides
  assert.equal(found.laser.points.slice(1).filter((q) => Math.abs(q[2] - 12) < 1e-4).length, 4, 'the ends on the top face');

  // the slab isolated: nothing stands on it, so the laser reaches its edges, 10 × 10 m
  await selectById(page, found.s.id);
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('h');
  await page.keyboard.press('i');
  assert.equal((await state(page)).isolated, 1);
  await laserMode();
  const alone = await laserAt(found.P);
  assert.ok(alone, 'the laser from the same point');
  assert.ok(spans(alone).every((d) => Math.abs(d - 10) < 1e-4), `edge to edge: ${spans(alone)}`);
  assert.match(alone.text.detail, /^length 10\.000 · width 10\.000 · thickness 0\.300 · clear — m$/);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Measure: the laser on an exploded model measures it as built', async () => {
  const { page, errors } = await open();
  const built = await els(page);
  // the west wall, as in the laser test above: 25 cm thick, 3.70 m high, 9.50 m between columns
  const westX = Math.min(...built.map((x) => x.box[0][0]));
  const wallId = built.filter((e) => e.category === 'Walls' && Math.abs(e.box[0][0] - westX) < 1e-4)
    .sort((p, q) => q.box[1][1] - p.box[1][1])[0].id;
  await page.click('#tb-explode');
  await page.locator('#explode-amount').fill('60');
  await page.waitForTimeout(300);
  assert.equal((await page.evaluate(() => window.viewer.state())).explode.amount, 0.6);
  await page.click('#fit');
  await page.waitForTimeout(500);
  await page.click('#tb-measure');
  await page.click('#m-mode [data-mode="laser"]');
  // click the wall where it is drawn now, moved out by the explode
  const wall = (await els(page)).find((e) => e.id === wallId);
  assert.ok(Math.abs(wall.box[0][0] - westX) > 0.5, 'the wall has moved');
  const face = [wall.box[0][0], (wall.box[0][1] + wall.box[1][1]) / 2, (wall.box[0][2] + wall.box[1][2]) / 2];
  await page.mouse.click(...(await page.evaluate((q) => window.viewer.project(q), face)));
  const w = (await page.evaluate(() => window.viewer.measures())).filter((m) => m.kind === 'laser').at(-1);
  assert.ok(w, 'the laser measures while exploded');
  assert.ok(Math.abs(w.info.thickness - 0.25) < 1e-4, `wall thickness ${w.info.thickness}`);
  assert.ok(Math.abs(w.info.along[1].span - 3.7) < 1e-4, `wall height ${w.info.along[1].span}`);
  assert.ok(Math.abs(w.info.along[0].span - 9.5) < 1e-4, `between the columns, as built ${w.info.along[0].span}`);
  assert.equal(w.info.clear, null);
  // its start is on the wall as built (the Revit coordinates do not move with the explode)
  const asBuilt = await page.evaluate((x) => window.viewer.toRevit([x, 0, 0])[0], westX);
  assert.ok(Math.abs(w.origin[0] - asBuilt) < 1e-4, `origin x ${w.origin[0]} = ${asBuilt}`);
  // picking still finds the exploded model afterwards
  await page.click('#m-close');
  await page.mouse.click(...(await page.evaluate((q) => window.viewer.project(q), face)));
  assert.equal((await page.evaluate(() => window.viewer.state())).selected, wallId);
  assert.deepEqual(errors(), []);
  await page.close();
});


const overlap = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('panels do not overlap the inspect panel (desktop and phone)', async () => {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 800, height: 700 }, { width: 375, height: 812 }]) {
    const { page } = await open({ viewport });
    await page.click('#tb-explode');
    await page.click('#tb-colour');
    await page.click('#c-quick [data-field="Type"]');
    await page.click('#tb-filter');
    await page.locator('#f-list button').first().click();
    await page.waitForSelector('#panel:not([hidden])');
    const side = await page.locator('#side').boundingBox();
    const filterBox = await page.locator('#filter').boundingBox();
    const colourBox = await page.locator('#colour').boundingBox();
    const panelBox = await page.locator('#panel').boundingBox();
    assert.ok(!overlap(filterBox, panelBox), `${viewport.width}px: filter overlaps the inspect panel`);
    assert.ok(!overlap(colourBox, panelBox), `${viewport.width}px: colour overlaps the inspect panel`);
    assert.ok(!overlap(side, panelBox), `${viewport.width}px: tools overlap the inspect panel`);
    if (viewport.width > 640) {
      const bar = await page.locator('#pick').boundingBox();
      assert.ok(bar, `${viewport.width}px: the Hide / Isolate bubble shows`);
      assert.ok(!overlap(bar, panelBox), `${viewport.width}px: the bubble overlaps the inspect panel`);
      assert.ok(bar.x >= 0 && bar.y >= 0 && bar.x + bar.width <= viewport.width && bar.y + bar.height <= viewport.height);
    } else {
      assert.deepEqual(await page.$$eval('#side section', (s) => s.filter((x) => !x.hidden).map((x) => x.id)), ['filter'],
        'phones: one tool panel at a time');
      assert.ok(await page.isHidden('#pick'), 'phones: no floating bar');
      assert.ok(await page.isVisible('#panel .pactions'), 'phones: Hide / Isolate in the sheet');
      await page.click('#panel .pk-more[data-act="isolate"]');
      const menu = await page.locator('#pk-menu').boundingBox();
      assert.ok(menu.x >= 0 && menu.x + menu.width <= viewport.width && menu.y + menu.height <= viewport.height, 'menu on screen');
      await page.click('#pk-menu [data-scope="element"]');
      assert.equal((await state(page)).isolated, 1);
    }
    const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    assert.ok(sw <= cw, `${viewport.width}px: scrollWidth ${sw} > clientWidth ${cw}`);
    await page.close();
  }
});

test('phones: a page that opens with the Views card and a selection keeps the sheet\'s × clear; the card scrolls instead', async () => {
  // written by "several selected: a view and Save file keep them" above
  const { page, errors } = await open({ viewport: { width: 375, height: 812 }, file: path.join(out, 'views-three-selected.html') });
  assert.ok(await page.isVisible('#views'));
  assert.ok(await page.isVisible('#panel'));
  const panelBox = await page.locator('#panel').boundingBox();
  assert.ok(!overlap(await page.locator('#views').boundingBox(), panelBox), 'the Views card stays above the sheet');
  const x = await page.locator('#panel .p-close').boundingBox();
  assert.ok(await page.evaluate(([px, py]) => !!document.elementFromPoint(px, py)?.closest('.p-close'), [x.x + x.width / 2, x.y + x.height / 2]),
    'a tap on the × reaches it');
  // what does not fit scrolls inside the card
  const body = await page.$eval('#views .f-body', (b) => ({ scroll: b.scrollHeight, client: b.clientHeight }));
  assert.ok(body.scroll > body.client, `the card's body scrolls: ${body.scroll} > ${body.client}`);
  await page.locator('#v-note').scrollIntoViewIfNeeded();
  const note = await page.locator('#v-note').boundingBox(), card = await page.locator('#views').boundingBox();
  assert.ok(note.y >= card.y && note.y + 4 <= card.y + card.height, 'its last line can be scrolled to');
  await page.click('#panel .p-close');
  assert.ok(await page.isHidden('#panel'));
  assert.deepEqual(errors(), []);
  await page.close();
});

// ---------- quantity take-off ----------
const qtoOf = (page) => page.evaluate(() => window.viewer.qto());
const closeTo = (a, b, msg) => assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
const exact = (d, name) => d.paramNumbers?.[name] ?? d.typeParamNumbers?.[name];
const sumOf = (ds, name) => Number(ds.reduce((s, d) => s + (exact(d, name) ?? 0), 0).toPrecision(12));

/** Files of a zip with stored entries: name -> text. */
function unzip(bytes) {
  const out = {};
  for (let at = 0; bytes.readUInt32LE(at) === 0x04034b50;) {
    const size = bytes.readUInt32LE(at + 18), n = bytes.readUInt16LE(at + 26);
    out[bytes.subarray(at + 30, at + 30 + n).toString('utf8')] = bytes.subarray(at + 30 + n, at + 30 + n + size).toString('utf8');
    at += 30 + n + size;
  }
  return out;
}

test('Quantities: exact totals by category and type; follows the filter; columns, grouping and sorting', async () => {
  const { page, errors } = await open();
  await page.click('#tb-qto');
  await page.waitForSelector('#qto:not([hidden])');
  let q = await qtoOf(page);
  assert.deepEqual(q.head, ['Category', 'Type', 'Count', 'Volume (m³)', 'Area (m²)']);
  const total = q.rows.at(-1);
  assert.equal(total.kind, 'total');
  assert.equal(total.n, data.length);
  closeTo(total.cells[3], sumOf(data, 'Volume'), 'volume total');
  closeTo(total.cells[4], sumOf(data, 'Area'), 'area total');
  // the rounded text ("1 m²" for 0.96 m²) would add up to something else
  const textSum = data.reduce((s, d) => s + parseFloat(d.params.Area), 0);
  assert.ok(Math.abs(textSum - total.cells[4]) > 1, `exact ${total.cells[4]}, text ${textSum}`);
  // every group row: its elements and their exact sums
  for (const r of q.rows.filter((x) => x.kind === 'group')) {
    const ds = data.filter((d) => d.category === r.cells[0] && d.type === r.cells[1]);
    assert.equal(r.n, ds.length, `${r.cells[0]} / ${r.cells[1]}`);
    closeTo(r.cells[3], sumOf(ds, 'Volume'), `${r.cells[1]} volume`);
  }
  const gm = q.rows.find((x) => x.kind === 'subtotal' && x.cells[0] === 'Generic Models');
  assert.equal(gm.n, data.filter((d) => d.category === 'Generic Models').length, 'subtotal of a category with two types');
  assert.match(await page.textContent('#q-table tfoot'), /Total/);

  // the filter narrows what is counted; All counts everything
  await page.click('#tb-filter');
  await setRule(page, 'Category', 'eq', 'Walls');
  const walls = data.filter((d) => d.category === 'Walls');
  q = await qtoOf(page);
  assert.equal(q.rows.at(-1).n, walls.length);
  assert.match(await page.textContent('#q-count'), new RegExp(`^${walls.length} of ${data.length} elements`));
  await page.click('#q-scope [data-scope="all"]');
  assert.equal((await qtoOf(page)).rows.at(-1).n, data.length);
  await page.click('#q-scope [data-scope="visible"]');
  await page.click('#f-clear');
  assert.equal((await qtoOf(page)).rows.at(-1).n, data.length);

  // a type parameter column (exact values); unknown names are refused
  await page.fill('#q-col-add', 'width');
  await page.press('#q-col-add', 'Enter');
  q = await qtoOf(page);
  assert.deepEqual(q.head.slice(2), ['Count', 'Volume (m³)', 'Area (m²)', 'Width']);
  closeTo(q.rows.at(-1).cells[5], sumOf(data, 'Width'), 'width total');
  await page.fill('#q-col-add', 'No such parameter');
  await page.press('#q-col-add', 'Enter');
  assert.equal((await qtoOf(page)).head.length, 6);
  assert.equal(await page.$eval('#q-col-add', (i) => i.validity.valid), false);
  await page.fill('#q-col-add', '');
  // Sum -> Max
  await page.selectOption('#q-cols select[data-c="3"]', 'max');   // Count, Volume, Area, Width
  closeTo((await qtoOf(page)).rows.at(-1).cells[5], Math.max(...data.map((d) => exact(d, 'Width'))), 'width max');
  await page.click('#q-cols button[data-c="3"]');
  assert.deepEqual((await qtoOf(page)).head.slice(3), ['Volume (m³)', 'Area (m²)']);

  // group by Level too, then by Category alone
  await page.fill('#q-group-add', 'Level');
  await page.press('#q-group-add', 'Enter');
  assert.deepEqual((await qtoOf(page)).head.slice(0, 3), ['Category', 'Type', 'Level']);
  await page.click('#q-groups button[data-g="2"]');
  await page.click('#q-groups button[data-g="1"]');
  q = await qtoOf(page);
  assert.deepEqual(q.head, ['Category', 'Count', 'Volume (m³)', 'Area (m²)']);
  assert.deepEqual(q.rows.filter((r) => r.kind === 'group').map((r) => r.cells[0]),
    [...new Set(data.map((d) => d.category))].sort((a, b) => a.localeCompare(b)));

  // sort: biggest volume first, then smallest first, then back to names
  const volumes = async () => (await qtoOf(page)).rows.filter((r) => r.kind === 'group').map((r) => r.cells[2]);
  await page.click('#q-table th[data-key="c1"] button');   // Volume: the column after Count
  assert.equal(await page.getAttribute('#q-table th[data-key="c1"]', 'aria-sort'), 'descending');
  let v = await volumes();
  assert.deepEqual(v, [...v].sort((a, b) => b - a));
  await page.click('#q-table th[data-key="c1"] button');
  v = await volumes();
  assert.deepEqual(v, [...v].sort((a, b) => a - b));
  await page.click('#q-table th[data-key="c1"] button');
  assert.equal(await page.getAttribute('#q-table th[data-key="c1"]', 'aria-sort'), 'none');
  assert.deepEqual(errors(), []);
  await page.close();
});

/** A drag with the mouse from near the left of `from` (on its name) to a point of `to` (fx: 0 its left edge, 1 its right). */
async function dragQto(page, from, to, fx) {
  const a = await page.locator(from).boundingBox(), b = await page.locator(to).boundingBox();
  await page.mouse.move(a.x + Math.min(18, a.width / 4), a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * fx, b.y + b.height / 2, { steps: 6 });
  await page.mouse.up();
}

test('Quantities: a Group by or a column dragged by its chip or its header to another place, or across; Ctrl+← →; the sort stays on its column; Esc leaves it', async () => {
  const { page, errors } = await open();
  await page.click('#tb-qto');
  await page.waitForSelector('#qto:not([hidden])');
  const spec = async () => (await qtoOf(page)).spec;
  const head = async () => (await qtoOf(page)).head;
  assert.deepEqual(await head(), ['Category', 'Type', 'Count', 'Volume (m³)', 'Area (m²)']);

  // the Type chip dragged before Category: grouped by Type first; a bar showed where it went
  const a = await page.locator('#q-bar [data-field="group:1"]').boundingBox(), b = await page.locator('#q-bar [data-field="group:0"]').boundingBox();
  await page.mouse.move(a.x + 18, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + 4, b.y + b.height / 2, { steps: 6 });
  assert.equal(await page.isVisible('#q-drop'), true);
  assert.equal(await page.textContent('#q-ghost'), 'Type');
  await page.mouse.up();
  assert.deepEqual((await spec()).groupBy, ['Type', 'Category']);
  assert.deepEqual((await head()).slice(0, 2), ['Type', 'Category']);
  assert.equal(await page.$('#q-drop, #q-ghost'), null, 'the bar and the name gone');

  // Area's header dragged before Volume's: the columns swapped, nothing sorted by the drag
  await dragQto(page, '#q-table th[data-field="col:2"]', '#q-table th[data-field="col:1"]', 0.2);
  assert.deepEqual((await head()).slice(3), ['Area (m²)', 'Volume (m³)']);
  assert.equal((await spec()).sort, null);
  // a header dragged and let go over itself: where it was, and not sorted (the click it ends with does nothing)
  await dragQto(page, '#q-table th[data-field="col:1"]', '#q-table th[data-field="col:1"]', 0.8);
  assert.deepEqual([(await head()).slice(3), (await spec()).sort], [['Area (m²)', 'Volume (m³)'], null]);
  // sorted by Volume (a click), Volume dragged back before Area: the sort stays on it
  await page.click('#q-table th[data-field="col:2"] button');
  assert.deepEqual((await spec()).sort, { by: 'c2', dir: -1 });
  await dragQto(page, '#q-table th[data-field="col:2"]', '#q-table th[data-field="col:1"]', 0.2);
  assert.deepEqual([(await head()).slice(3), (await spec()).sort], [['Volume (m³)', 'Area (m²)'], { by: 'c1', dir: -1 }]);
  assert.equal(await page.getAttribute('#q-table th[data-key="c1"]', 'aria-sort'), 'descending');

  // the Category chip into Columns, before Volume: grouped by Type alone, Category each type's (or varies)
  await dragQto(page, '#q-bar [data-field="group:1"]', '#q-bar [data-field="col:1"]', 0.1);
  let q = await qtoOf(page);
  assert.deepEqual(q.spec.groupBy, ['Type']);
  assert.deepEqual(q.head, ['Type', 'Count', 'Category', 'Volume (m³)', 'Area (m²)']);
  assert.deepEqual(q.spec.sort, { by: 'c2', dir: -1 }, 'still on Volume');
  for (const r of q.rows.filter((x) => x.kind === 'group')) {
    const cats = new Set(data.filter((d) => d.type === r.cells[0]).map((d) => d.category));
    assert.equal(r.cells[2], cats.size === 1 ? [...cats][0] : 'varies', r.cells[0]);
  }
  // its header on Type's right half: a Group by again, after Type
  await dragQto(page, '#q-table th[data-field="col:1"]', '#q-table th[data-field="group:0"]', 0.8);
  assert.deepEqual((await spec()).groupBy, ['Type', 'Category']);
  assert.deepEqual((await head()).slice(0, 3), ['Type', 'Category', 'Count']);

  // Count moves like any column: its header after Area's, the sort staying on Volume
  assert.deepEqual((await spec()).sort, { by: 'c1', dir: -1 });
  await dragQto(page, '#q-table th[data-key="count"]', '#q-table th[data-field="col:2"]', 0.8);
  assert.deepEqual([(await head()).slice(2), (await spec()).sort], [['Volume (m³)', 'Area (m²)', 'Count'], { by: 'c0', dir: -1 }]);
  // its chip, back first with Ctrl+← twice
  await page.focus('#q-bar [data-field="col:2"]');
  await page.keyboard.press('Control+ArrowLeft');
  await page.keyboard.press('Control+ArrowLeft');
  assert.deepEqual((await head()).slice(2), ['Count', 'Volume (m³)', 'Area (m²)']);
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Count');
  // not into Group by: no bar there, and nothing changes
  const before0 = await spec();
  const cc = await page.locator('#q-bar [data-field="col:0"]').boundingBox(), gg = await page.locator('#q-bar [data-field="group:0"]').boundingBox();
  await page.mouse.move(cc.x + 10, cc.y + cc.height / 2);
  await page.mouse.down();
  await page.mouse.move(gg.x + gg.width * 0.3, gg.y + gg.height / 2, { steps: 6 });
  assert.equal(await page.isVisible('#q-drop'), false);
  await page.mouse.up();
  assert.deepEqual(await spec(), before0);
  // × takes it away (kept so); + Count brings it back, first
  assert.equal(await page.isVisible('#q-count-add'), false);
  await page.click('#q-cols button[data-c="0"]');
  assert.deepEqual((await head()).slice(2), ['Volume (m³)', 'Area (m²)']);
  assert.equal((await spec()).count, false);
  assert.equal(await page.isVisible('#q-count-add'), true);
  await page.reload();
  await page.waitForSelector('#status', { state: 'hidden' });
  if (await page.isHidden('#qto')) await page.click('#tb-qto');
  assert.deepEqual((await head()).slice(2), ['Volume (m³)', 'Area (m²)'], 'still away after a reload');
  await page.click('#q-count-add');
  assert.deepEqual((await head()).slice(2), ['Count', 'Volume (m³)', 'Area (m²)']);
  assert.equal(await page.isVisible('#q-count-add'), false);

  // Ctrl+← on the Category chip: first again, still focused; first already: as it is
  await page.focus('#q-bar [data-field="group:1"]');
  await page.keyboard.press('Control+ArrowLeft');
  assert.deepEqual((await spec()).groupBy, ['Category', 'Type']);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.field), 'group:0');
  await page.keyboard.press('Control+ArrowLeft');
  assert.deepEqual((await spec()).groupBy, ['Category', 'Type']);
  await page.keyboard.press('Control+ArrowRight');
  assert.deepEqual((await spec()).groupBy, ['Type', 'Category']);

  // Esc while a header is dragged: as it was, and letting go over another header sorts nothing
  const before = await spec();
  const c = await page.locator('#q-table th[data-field="group:0"]').boundingBox(), d = await page.locator('#q-table th[data-field="col:1"]').boundingBox();
  await page.mouse.move(c.x + 12, c.y + c.height / 2);
  await page.mouse.down();
  await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2, { steps: 6 });
  await page.keyboard.press('Escape');
  assert.equal(await page.$('#q-drop'), null);
  await page.mouse.up();
  assert.deepEqual(await spec(), before);
  assert.equal(await page.isVisible('#qto'), true, 'Esc left Quantities open');
  // a click on a header still sorts
  await page.click('#q-table th[data-field="group:0"] button');
  assert.deepEqual((await spec()).sort, { by: 'k0', dir: 1 });
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Quantities: rows show, isolate and hide their elements; one row per element selects it', async () => {
  const { page, errors } = await open();
  await page.click('#tb-qto');
  const walls = data.filter((d) => d.category === 'Walls');
  const wallRow = page.locator('#q-table tbody tr', { hasText: 'Obloga od Kulira' });
  // a row highlights its elements and zooms to them; again, or Esc, turns that off
  await wallRow.click();
  assert.equal((await qtoOf(page)).highlighted, 1);
  assert.equal(await wallRow.getAttribute('class'), 'q-group on');
  await page.keyboard.press('Escape');
  assert.equal((await qtoOf(page)).highlighted, 0);
  const subtotal = page.locator('#q-table tbody tr.q-subtotal', { hasText: 'Walls' });
  await subtotal.click();
  assert.equal((await qtoOf(page)).highlighted, walls.length);
  await subtotal.click();
  assert.equal((await qtoOf(page)).highlighted, 0);

  // Isolate from the row: only those elements show, and the table counts them alone
  await subtotal.hover();
  await subtotal.locator('button[data-a="isolate"]').click();
  assert.equal((await state(page)).isolated, walls.length);
  assert.equal(await shownCount(page), walls.length);
  assert.equal((await qtoOf(page)).rows.at(-1).n, walls.length);
  await page.click('#vis-all');
  // Hide from the row
  const floors = page.locator('#q-table tbody tr', { hasText: 'Ploča 30 cm' });
  await floors.hover();
  await floors.locator('button[data-a="hide"]').click();
  const nFloors = data.filter((d) => d.category === 'Floors').length;
  assert.equal(await shownCount(page), data.length - nFloors);
  await page.click('#vis-all');

  // one row per element: Element ID column; a row selects its element
  await page.check('#q-itemize');
  const q = await qtoOf(page);
  assert.deepEqual(q.head.slice(0, 3), ['Category', 'Type', 'Element ID']);
  assert.equal(q.rows.filter((r) => r.kind === 'item').length, data.length);
  await page.locator('#q-table tbody tr', { hasText: '843064' }).click();
  assert.equal((await state(page)).selected, 843064);
  assert.ok(await page.isVisible('#panel'));
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Quantities: formula columns; Excel and CSV files; the setup is remembered', async () => {
  const { page, errors } = await open();
  await page.click('#tb-qto');
  await page.click('#q-formula');
  await page.fill('#q-fname', 'Concrete (kg)');
  await page.fill('#q-fexpr', '[Nope] * 2');
  await page.click('#q-fform button[type="submit"]');
  assert.match(await page.textContent('#q-ferr'), /Not a parameter in this model: Nope/);
  await page.fill('#q-fexpr', '[Volume] * 2,4 *');
  await page.click('#q-fform button[type="submit"]');
  assert.match(await page.textContent('#q-ferr'), /ends too early/);
  await page.fill('#q-fexpr', '[volume] * 2400');
  await page.click('#q-fform button[type="submit"]');
  assert.ok(await page.isHidden('#q-fform'));
  let q = await qtoOf(page);
  assert.equal(q.head.at(-1), 'Concrete (kg)');
  closeTo(q.rows.at(-1).cells.at(-1), sumOf(data, 'Volume') * 2400, 'concrete');
  // change it from its chip
  await page.click('#q-cols button[data-edit]');
  await page.fill('#q-fexpr', '[Volume] * 2500');
  await page.click('#q-fform button[type="submit"]');
  q = await qtoOf(page);
  closeTo(q.rows.at(-1).cells.at(-1), sumOf(data, 'Volume') * 2500, 'concrete, changed');
  assert.equal(q.head.length, 6);

  // Excel: numbers as numbers, a title block, the formula written down
  const [xl] = await Promise.all([page.waitForEvent('download'), page.click('#q-xlsx')]);
  assert.equal(xl.suggestedFilename(), 'Sintetički model_Export_quantities.xlsx');
  const files = unzip(fs.readFileSync(await xl.path()));
  const ws = files['xl/worksheets/sheet1.xml'];
  assert.ok(ws, 'the sheet is in the workbook');
  assert.match(ws, /<t>Quantities – Sintetički model<\/t>/);
  assert.match(ws, /<t>Concrete \(kg\) = \[Volume\] \* 2500<\/t>/);
  assert.ok(ws.includes(`<v>${q.rows.at(-1).cells[3]}</v>`), 'the volume total as a number');
  assert.ok(ws.includes(`<v>${data.length}</v>`), 'the count');
  // CSV
  const [csv] = await Promise.all([page.waitForEvent('download'), page.click('#q-csv')]);
  assert.equal(csv.suggestedFilename(), 'Sintetički model_Export_quantities.csv');
  const text = fs.readFileSync(await csv.path(), 'utf8');
  assert.ok(text.startsWith('﻿'));
  const lines = text.slice(1).trim().split('\r\n');
  assert.equal(lines[0], ['Category', 'Type', 'Count', 'Volume (m³)', 'Area (m²)', 'Concrete (kg)'].join(','));
  assert.equal(lines.length, q.rows.length + 1);
  assert.match(lines.at(-1), new RegExp(`^Total,,${data.length},`));

  // the columns and grouping are remembered for this model
  await page.reload();
  assert.equal(await page.evaluate(() => window.viewer.ready), true);
  await page.click('#tb-qto');
  assert.deepEqual((await qtoOf(page)).head, ['Category', 'Type', 'Count', 'Volume (m³)', 'Area (m²)', 'Concrete (kg)']);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Quantities: the table fits beside the inspect panel and under the tools; resizable; phones', async () => {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 800, height: 700 }, { width: 375, height: 812 }]) {
    const { page } = await open({ viewport });
    await page.click('#tb-qto');
    const qbox = () => page.locator('#qto').boundingBox();
    let box = await qbox();
    assert.ok(box.x >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height, `${viewport.width}px: on screen`);
    const tools = await page.locator('#tools').boundingBox();
    assert.ok(!overlap(tools, box), `${viewport.width}px: the tools overlap the table`);
    assert.ok(await page.isHidden('#hint'), 'the hint makes room');
    if (viewport.width > 640) {
      assert.equal((await page.$eval('#q-bar', (b) => b.hidden)), false, 'grouping and columns shown');
      await page.click('#tb-filter');
      box = await qbox();   // the panel docked: the table starts beside it
      assert.ok(!overlap(await page.locator('#filter').boundingBox(), box), `${viewport.width}px: the filter overlaps the table`);
      // inspect an element (picked from the table: the middle of the view is under the filter at 800 px)
      await page.check('#q-itemize');
      // short beside the panel: grouping and columns scroll, the rows keep room, all inside the table's card
      const [qb, qw, qc] = [await page.locator('#q-bar').boundingBox(), await page.locator('.q-wrap').boundingBox(), await qbox()];
      assert.ok(qw.height >= 70 && qb.height >= 60 && qw.y + qw.height <= qc.y + qc.height + 1, `${viewport.width}px: rows ${qw.height} px, grouping and columns ${qb.height} px`);
      await page.locator('#q-table tbody tr.q-item').first().click();
      await page.waitForSelector('#panel:not([hidden])');
      box = await qbox();
      assert.ok(!overlap(await page.locator('#panel').boundingBox(), box), `${viewport.width}px: the table overlaps the inspect panel`);
      // drag the top edge up: taller, and remembered
      const h0 = box.height;
      const grip = await page.locator('#q-grip').boundingBox();
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
      await page.mouse.down();
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 - 100, { steps: 4 });
      await page.mouse.up();
      const h1 = (await qbox()).height;
      assert.ok(Math.abs(h1 - (h0 + 100)) <= 2, `resized: ${h0} -> ${h1}`);
    } else {
      assert.equal((await page.$eval('#q-bar', (b) => b.hidden)), true, 'phones: the table gets the room');
      await page.click('#q-setup');
      assert.equal((await page.$eval('#q-bar', (b) => b.hidden)), false);
      await page.click('#tb-filter');
      assert.ok(await page.isHidden('#qto'), 'phones: one tool panel at a time');
      await page.click('#tb-qto');
    }
    const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    assert.ok(sw <= cw, `${viewport.width}px: scrollWidth ${sw} > clientWidth ${cw}`);
    await page.close();
  }
});

test('phone layout has no horizontal scroll', async () => {
  const { page } = await open({ viewport: { width: 375, height: 812 } });
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  assert.ok(sw <= cw, `scrollWidth ${sw} > clientWidth ${cw}`);
  await page.close();
});

test('toolbar buttons have icons; phones show the icons only, on one row', async () => {
  const { page, errors } = await open();
  const tools = page.locator('.tool');   // the rail's ten and the top bar's three
  const n = await tools.count();
  assert.equal(n, 13);
  assert.equal(await page.locator('#tools .tool').count(), 10);
  assert.equal(await page.locator('#head .tool').count(), 3);
  for (let i = 0; i < n; i++) assert.equal(await tools.nth(i).locator('svg').count(), 1, `tool ${i} has an icon`);
  assert.ok(await page.isVisible('#tb-filter .tl'), 'wide screens: labels shown');
  for (const id of ['#fit', '#settings-toggle', '#vis-undo', '#vis-all', '#vis-cuts', '#vis-clash', '#q-xlsx', '#q-csv']) assert.equal(await page.locator(`${id} svg`).count(), 1, `${id} has an icon`);
  assert.deepEqual(errors(), []);
  await page.close();

  const phone = (await open({ viewport: { width: 375, height: 812 } })).page;
  let box = await phone.locator('#tools').boundingBox();
  assert.ok(box.height < 56, `one row of tools: ${box.height}px`);
  const label = await phone.locator('#tb-filter .tl').boundingBox();
  assert.ok(label.width <= 1, 'phones: the label is only for screen readers');
  // the names stay
  for (const name of ['Files', 'Explode', 'Filter', 'Colour', 'Cuts', 'Measure', 'Zones', 'Areas', 'Clashes', 'Quantities', 'Views', 'Save']) {
    assert.equal(await phone.getByRole('button', { name, exact: true }).count(), 1, `button named ${name}`);
  }
  // still one row with a count on Views and the colour dot
  await phone.click('#tb-views');
  await phone.fill('#v-name', 'One');
  await phone.press('#v-name', 'Enter');
  await phone.click('#tb-colour');
  await phone.click('#c-quick [data-field="Type"]');
  assert.ok(await phone.isVisible('#tb-views-n') && await phone.isVisible('#tb-colour-dot'));
  box = await phone.locator('#tools').boundingBox();
  assert.ok(box.height < 56, `one row of tools with the count and the dot: ${box.height}px`);
  await phone.close();
  // a narrower phone too
  const narrow = (await open({ viewport: { width: 360, height: 780 } })).page;
  box = await narrow.locator('#tools').boundingBox();
  assert.ok(box.height < 56, `360 px: one row of tools: ${box.height}px`);
  await narrow.close();
});

test('model information folds away to the title, remembered; folded at first; on PCs it drops down, moving nothing', async () => {
  const { page, errors } = await open();
  assert.ok(await page.isHidden('#doc-meta'), 'folded at first');
  const top0 = (await page.locator('#tools').boundingBox()).y;
  await page.click('#head-toggle');
  assert.ok(await page.isVisible('#doc-meta'));
  assert.equal(await page.getAttribute('#head-toggle', 'aria-expanded'), 'true');
  assert.equal((await page.locator('#tools').boundingBox()).y, top0, 'a drop-down: the rail stays where it is');
  await page.reload();
  assert.equal(await page.evaluate(() => window.viewer.ready), true);
  assert.ok(await page.isVisible('#doc-meta'), 'remembered');
  await page.click('#head-toggle');
  assert.ok(await page.isHidden('#doc-meta'));
  assert.deepEqual(errors(), []);
  await page.close();

  const phone = (await open({ viewport: { width: 375, height: 812 } })).page;
  assert.ok(await phone.isHidden('#doc-meta'), 'phones: folded at first');
  assert.equal(await phone.textContent('#doc-title'), 'Sintetički model');
  await phone.close();
});

test('grid: Show the grid in Settings (the gear by Fit model) hides and shows it; a view and Save on the toolbar keep it', async () => {
  const first = await open({ init: noPicker });
  const { page } = first;
  assert.equal((await state(page)).grid, true);
  assert.ok(await page.isHidden('#settings'), 'Settings closed at first');
  await page.click('#settings-toggle');
  assert.equal(await page.getAttribute('#settings-toggle', 'aria-expanded'), 'true');
  assert.ok(await page.isChecked('#set-grid'));
  await page.click('#set-grid');
  assert.equal((await state(page)).grid, false);
  assert.ok(!(await page.isChecked('#set-grid')));
  await page.click('#tb-views');
  await page.fill('#v-name', 'No grid');
  await page.press('#v-name', 'Enter');
  await page.click('#set-grid');
  assert.equal((await state(page)).grid, true);
  await page.click('#v-list [data-a="go"]');
  assert.equal((await state(page)).grid, false, 'the view hides it again');
  assert.ok(!(await page.isChecked('#set-grid')), 'and Settings say so');
  await page.click('#v-close');
  // Save on the toolbar does what Save file in Views does
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#tb-save')]);
  assert.equal(dl.suggestedFilename(), 'synthetic.html');
  const saved = path.join(out, 'grid-off-saved.html');
  await dl.saveAs(saved);
  await page.waitForFunction(() => !document.querySelector('#tb-save').disabled);
  assert.deepEqual(first.errors(), []);
  await page.close();

  const second = await open({ file: saved });
  assert.equal((await state(second.page)).grid, false, 'the copy opens without the grid');
  assert.deepEqual((await second.page.evaluate(() => window.viewer.views())).map((v) => v.name), ['No grid']);
  await second.page.click('#settings-toggle');
  assert.ok(!(await second.page.isChecked('#set-grid')));
  await second.page.click('#set-grid');
  assert.equal((await state(second.page)).grid, true);
  assert.deepEqual(second.errors(), []);
  await second.page.close();
});

test('Settings: the units of what is measured and worked out, the theme; both kept in this browser, Metric defaults', async () => {
  const { page, errors } = await open({ init: noPicker });
  const unitSel = (k, what = 'unit') => `#set-units select[data-kind="${k}"][data-what="${what}"]`;
  const meta = () => page.textContent('#doc-meta');
  const size = (t, unit) => t.match(new RegExp(`· ([\\d,.]+) × ([\\d,.]+) ${unit} in plan, ([\\d,.]+) ${unit} high$`)).slice(1).map((x) => Number(x.replace(/,/g, '')));
  const inM = size(await meta(), 'm');
  // Quantities at the defaults: each column in the unit the file writes it
  await page.click('#tb-qto');
  let q = await qtoOf(page);
  assert.deepEqual(q.head.slice(-2), ['Volume (m³)', 'Area (m²)']);
  const m3 = q.rows.at(-1).cells[q.head.indexOf('Volume (m³)')], m2 = q.rows.at(-1).cells[q.head.indexOf('Area (m²)')];
  await page.click('#q-close');
  await page.click('#settings-toggle');
  assert.equal(await page.inputValue(unitSel('length')), 'm');
  assert.equal(await page.inputValue(unitSel('length', 'decimals')), '3');
  assert.deepEqual(await page.$$eval(`${unitSel('length')} option`, (l) => l.map((o) => o.value)), ['m', 'cm', 'mm', 'km']);
  assert.deepEqual(await page.$$eval(`${unitSel('weight')} option`, (l) => l.map((o) => o.value)), ['kg', 'g', 't']);
  assert.ok(await page.isDisabled('#set-reset'), 'at the defaults already');

  // millimetres: the model's size in the title card, its decimals 0
  await page.selectOption(unitSel('length'), 'mm');
  assert.equal(await page.inputValue(unitSel('length', 'decimals')), '0');
  const inMm = size(await meta(), 'mm');
  inMm.forEach((x, i) => assert.ok(Math.abs(x - inM[i] * 1000) <= 50, `${x} mm is ${inM[i]} m`));

  // dm³: the volume of the element selected, in the panel open, and the Volume column in Quantities
  await selectById(page, 843064);
  assert.match(await page.textContent('#panel'), / m³/);
  await page.selectOption(unitSel('volume'), 'dm³');
  const v = byId(843064).volume_m3;
  const shown = await page.$$eval('#panel tr', (rows) => rows.map((r) => r.textContent).find((t) => /^Volume/.test(t)));
  const dm3 = Number(shown.match(/([\d,]+) dm³/)[1].replace(/,/g, ''));
  assert.ok(Math.abs(dm3 - v * 1000) <= 0.5, `${shown} is ${v} m³`);
  await page.click('#tb-qto');
  q = await qtoOf(page);
  assert.deepEqual(q.head.slice(-2), ['Volume (dm³)', 'Area (m²)'], 'the volumes in dm³; the areas, at their default, as written');
  closeTo(q.rows.at(-1).cells[q.head.indexOf('Volume (dm³)')], m3 * 1000, 'the total in dm³');
  assert.equal(q.rows.at(-1).cells[q.head.indexOf('Area (m²)')], m2);
  await page.click('#q-close');

  // the theme: Dark, then the page again: the theme and the units kept, the Settings closed
  await page.click('#set-theme button[data-t="dark"]');
  assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
  await page.reload();
  await page.waitForSelector('#status', { state: 'hidden' });
  assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
  assert.ok(size(await meta(), 'mm'), 'still millimetres');
  await page.click('#settings-toggle');
  assert.equal(await page.inputValue(unitSel('volume')), 'dm³');
  assert.equal(await page.getAttribute('#set-theme button[data-t="dark"]', 'aria-pressed'), 'true');
  // Auto: the system's again; Metric defaults: metres
  await page.click('#set-theme button[data-t="auto"]');
  assert.equal(await page.getAttribute('html', 'data-theme'), null);
  await page.click('#set-reset');
  assert.equal(await page.inputValue(unitSel('length')), 'm');
  assert.equal(await page.inputValue(unitSel('volume')), 'm³');
  assert.deepEqual(size(await meta(), 'm'), inM);
  assert.ok(await page.isDisabled('#set-reset'));
  assert.deepEqual(errors(), []);
  await page.close();
});

test('phones: the colour picker fits on the screen and a tap picks a colour', async () => {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(html).href);
  await page.waitForSelector('#status', { state: 'hidden' });
  await page.tap('#tb-colour');
  await page.tap('#c-quick [data-field="Category"]');
  const n = (await state(page)).colour.entries.length;
  const last = n - 1;
  await page.tap(`#c-legend button[data-colour="${last}"]`);   // the legend scrolls it into view
  await page.waitForTimeout(150);
  assert.ok(await page.isVisible('#cpick'), 'still open after the legend scrolled the swatch into view');
  const vp = page.viewportSize();
  const box = await page.locator('#cpick').boundingBox();
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= vp.width && box.y + box.height <= vp.height, JSON.stringify(box));
  const cell = await page.locator('#cp-grid button').first().boundingBox();
  assert.ok(cell.width >= 20, `palette cells ${cell.width}px wide`);
  await page.tap('#cp-grid button[aria-label="Process blue"]');
  assert.ok(await page.isHidden('#cpick'));
  const label = (await state(page)).colour.entries[last].label;
  assert.ok((await state(page)).colour.picked[label]);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('phones: the inspect sheet closes with ×, a swipe down and the Back button; × stays in view', async () => {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(html).href);
  assert.equal(await page.evaluate(() => window.viewer.ready), true);
  await page.waitForSelector('#status', { state: 'hidden' });
  // an element low on the screen: where the sheet's buttons appear after the tap
  const vp = page.viewportSize();
  let target = null;
  for (const e of await els(page)) {
    const [x, y] = await page.evaluate((id) => window.viewer.screenPoint(id), e.id);
    if (e.category === 'Walls' && y > vp.height * 0.6 && y < vp.height - 40 && x > 40 && x < vp.width - 40) { target = [x, y]; break; }
  }
  assert.ok(target, 'a wall low on the screen');
  const openSheet = async () => {
    await page.touchscreen.tap(...target);
    await page.waitForSelector('#panel:not([hidden])');
    // the click that follows the tap must not press a button of the sheet
    const st = await page.evaluate(() => window.viewer.state());
    assert.equal(st.hidden, 0, 'nothing hidden by the tap');
    assert.equal(st.isolated, null, 'nothing isolated by the tap');
  };
  const closed = () => page.waitForSelector('#panel', { state: 'hidden', timeout: 3000 });

  // × is big enough and stays in view when the properties are scrolled to the end
  await openSheet();
  await page.$eval('#panel .p-body', (b) => { for (const d of b.querySelectorAll('details')) d.open = true; b.scrollTop = b.scrollHeight; });
  const x = await page.locator('#close').boundingBox();
  assert.ok(x.width >= 44 && x.height >= 44, `× is ${x.width}×${x.height}`);
  assert.equal(await page.evaluate(([cx, cy]) => document.elementFromPoint(cx, cy)?.id, [x.x + x.width / 2, x.y + x.height / 2]), 'close');
  await page.touchscreen.tap(x.x + x.width / 2, x.y + x.height / 2);
  await closed();

  // a short drag on the header puts the sheet back; a long one closes it
  const drag = async (dy) => {
    const h = await page.locator('#panel .p-head').boundingBox();
    const sx = h.x + h.width / 2, sy = h.y + 8;
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    // a finger's pace: a move a frame
    for (let k = 1; k <= 8; k++) { await page.mouse.move(sx, sy + (dy * k) / 8); await page.waitForTimeout(16); }
    await page.mouse.up();
  };
  await openSheet();
  await drag(30);
  assert.ok(await page.isVisible('#panel'), 'a short drag does not close');
  assert.equal(await page.$eval('#panel', (p) => p.style.transform), '');
  await drag(140);
  await closed();

  // the Back button closes it, and only it: the page stays
  await openSheet();
  await page.goBack();
  await closed();
  assert.equal(await page.evaluate(() => window.viewer.ready), true);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('frames are drawn only when something changes, and every change is drawn', async () => {
  const { page, errors } = await open({ reducedMotion: 'no-preference' });
  const frames = async () => (await page.evaluate(() => window.viewer.stats())).frames;
  // until no frame has been drawn for 400 ms (orbit damping runs on for about a second)
  const settle = async () => {
    let last = await frames(), since = Date.now();
    const t0 = Date.now();
    while (Date.now() - since < 400) {
      assert.ok(Date.now() - t0 < 4000, 'the view never comes to rest');
      await page.waitForTimeout(50);
      const n = await frames();
      if (n !== last) { last = n; since = Date.now(); }
    }
  };
  const shot = () => page.locator('#viewport canvas').screenshot();
  await settle();
  // still: no frames at all
  let f0 = await frames();
  await page.waitForTimeout(1000);
  assert.equal(await frames(), f0, 'a still model draws nothing');

  // orbiting draws, then stops
  const box = await page.locator('#viewport canvas').boundingBox();
  await page.mouse.move(box.x + 200, box.y + 200);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + 200 + i * 15, box.y + 200);
  await page.mouse.up();
  await settle();
  const f1 = await frames();
  assert.ok(f1 > f0 + 3, `orbiting drew ${f1 - f0} frames`);
  assert.equal((await page.evaluate(() => window.viewer.stats())).pixelRatio, 1, 'the last frame is at full resolution');

  // a filter applied after a typing pause is drawn
  const before = await shot();
  await page.click('#tb-filter');
  await page.fill('#f-search', 'Roofs');
  await page.waitForTimeout(600);
  assert.ok(!(await shot()).equals(before), 'the filtered model is drawn');
  // explode animates and stops
  await page.fill('#f-search', '');
  await page.click('#tb-explode');
  await settle();
  const f2 = await frames();
  await page.locator('#explode-amount').fill('60');
  await settle();
  const f3 = await frames();
  assert.ok(f3 > f2 + 3, `explode drew ${f3 - f2} frames`);
  // a theme change redraws the grid
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.waitForTimeout(300);
  assert.ok(await frames() > f3, 'the theme change is drawn');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('big model: the spatial index is built after loading and gives the same hits', async () => {
  const stress = path.join(out, 'stress.html');
  const hitsOf = async (noBvh) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    if (noBvh) await page.addInitScript(() => { window.__rteNoBvh = true; });
    await page.route(/^https?:/, (route) => route.abort());
    await page.goto(pathToFileURL(stress).href, { timeout: 120000 });
    assert.equal(await page.evaluate(() => window.viewer.ready), true);
    await page.waitForSelector('#status', { state: 'hidden', timeout: 120000 });
    if (!noBvh) {
      await page.waitForFunction(() => window.viewer.stats().bvh.pending === 0, null, { timeout: 60000 });
      assert.ok((await page.evaluate(() => window.viewer.stats().bvh.built)) >= 5, 'trees built (one per shared geometry)');
    }
    // click a grid of points over the hall (columns, beams, purlins, plates and bolts)
    const box = await page.locator('#viewport canvas').boundingBox();
    const ids = [];
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        await page.mouse.click(box.x + box.width * (0.3 + i * 0.13), box.y + box.height * (0.3 + j * 0.13));
        ids.push(await page.evaluate(() => window.viewer.state().selected));
        await page.keyboard.press('Escape');
      }
    }
    await page.close();
    return ids;
  };
  const withIndex = await hitsOf(false);
  const without = await hitsOf(true);
  assert.ok(withIndex.filter(Boolean).length >= 4, `clicks hit the frame: ${withIndex}`);
  assert.deepEqual(withIndex, without);
});

test('batches: the drawn model follows selection, hide, show all and ghost', async () => {
  const { page, errors } = await open();
  await page.waitForTimeout(300);
  const st = await page.evaluate(() => window.viewer.stats());
  assert.ok(st.calls <= 6, `a few draw calls: ${st.calls}`);
  const meshCount = await page.evaluate(() => window.viewer.elements().reduce((n, e) => n + e.colours.length, 0));
  assert.equal(st.batches.instances, meshCount, 'every mesh is in a batch');
  await page.click('#tb-filter');   // docked beside the view first: the spot stays put from here on
  // a few pixels in the middle of a wall facing the view
  const wall = (await els(page)).find((e) => e.category === 'Walls' && e.id === 843064);
  const [x, y] = await page.evaluate((id) => window.viewer.screenPoint(id), wall.id);
  const clip = { x: Math.round(x) - 3, y: Math.round(y) - 3, width: 6, height: 6 };
  const spot = async () => { await page.waitForTimeout(150); return page.screenshot({ clip }); };
  const plain = await spot();
  await page.mouse.click(x, y);
  assert.ok((await page.evaluate(() => window.viewer.state())).selected, 'an element under the spot');
  assert.ok(!(await spot()).equals(plain), 'the selected element is drawn highlighted');
  await page.keyboard.press('h');
  await page.keyboard.press('h');
  assert.equal((await page.evaluate(() => window.viewer.state())).hidden, 1);
  const hidden = await spot();
  assert.ok(!hidden.equals(plain), 'the hidden element is not drawn');
  await page.click('#vis-all');
  assert.ok((await spot()).equals(plain), 'shown again, as before');
  // ghost: everything but the roofs faint
  await page.click('#f-mode button[data-mode="ghost"]');
  await page.fill('#f-search', 'Roofs');
  await page.waitForTimeout(400);
  assert.equal((await page.evaluate(() => window.viewer.stats())).batches.ghost, true);
  const ghosted = await spot();
  assert.ok(!ghosted.equals(plain) && !ghosted.equals(hidden), 'the ghosted wall is drawn faint');
  await page.fill('#f-search', '');
  await page.waitForTimeout(400);
  assert.ok((await spot()).equals(plain), 'not ghosted any more');
  // coloured by type, then a Ghost: plain grey all the same (not its colour)
  await page.click('#tb-colour');
  await page.click('#c-quick [data-field="Type"]');
  await page.click('#c-close');
  assert.ok(!(await spot()).equals(plain), 'coloured by type');
  if (await page.isHidden('#filter')) await page.click('#tb-filter');
  await page.fill('#f-search', 'Roofs');
  await page.waitForTimeout(400);
  assert.ok((await spot()).equals(ghosted), 'a Ghost is not coloured');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('memory: the .glb is kept gzipped; Ghosts need no copy of their own; Download .glb gives the same bytes', async () => {
  const { page, errors } = await open();
  const m = await page.evaluate(() => window.viewer.memory());
  assert.ok(m.shapes > 0 && m.drawn > 0, 'the shapes are read and drawn');
  assert.equal(m.ghost, 0, 'no Ghost yet');
  assert.equal(m.gzip, true, 'the .glb is kept gzipped');
  assert.ok(m.kept < glb.length / 2, `kept ${m.kept} bytes of a ${glb.length}-byte .glb`);
  // everything but the roofs a Ghost: still no copy for them
  await page.click('#tb-filter');
  await page.click('#f-mode button[data-mode="ghost"]');
  await page.fill('#f-search', 'Roofs');
  await page.waitForFunction(() => window.viewer.elements().some((e) => e.ghost));
  assert.equal((await page.evaluate(() => window.viewer.memory())).ghost, 0, 'Ghosts are drawn from the drawn copy');
  // Download .glb unpacks it: the same bytes as exported
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#tb-download')]);
  assert.deepEqual(fs.readFileSync(await download.path()), glb);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('big model: a few draw calls; tiny parts are left out while the view moves', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(path.join(out, 'stress.html')).href, { timeout: 120000 });
  assert.equal(await page.evaluate(() => window.viewer.ready), true);
  await page.waitForSelector('#status', { state: 'hidden', timeout: 120000 });
  await page.waitForFunction(() => window.viewer.stats().lod.done, null, { timeout: 120000 });
  await page.waitForTimeout(300);
  const still = await page.evaluate(() => window.viewer.stats());
  assert.ok(still.calls <= 10, `draw calls: ${still.calls}`);
  assert.ok(still.batches.instances > 28000);
  const box = await page.locator('#viewport canvas').boundingBox();
  await page.mouse.move(box.x + 600, box.y + 400);
  await page.mouse.down();
  for (let i = 1; i <= 4; i++) {
    await page.mouse.move(box.x + 600 + i * 10, box.y + 400);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
  }
  const moving = await page.evaluate(() => window.viewer.stats());
  await page.mouse.up();
  assert.ok(moving.triangles < still.triangles * 0.8, `while moving ${moving.triangles} of ${still.triangles} triangles`);
  await page.waitForFunction(() => !document.body.classList.contains('moving'), null, { timeout: 10000 });
  await page.waitForTimeout(200);
  assert.equal((await page.evaluate(() => window.viewer.stats())).triangles, still.triangles, 'all drawn again when still');
  await page.close();
});

test('lighter versions are only drawn: clicks and measurements are the same with them as without', async () => {
  const stress = path.join(out, 'stress.html');
  const run = async (init) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    await page.addInitScript(init);
    await page.route(/^https?:/, (route) => route.abort());
    await page.goto(pathToFileURL(stress).href, { timeout: 120000 });
    assert.equal(await page.evaluate(() => window.viewer.ready), true);
    await page.waitForSelector('#status', { state: 'hidden', timeout: 120000 });
    await page.waitForFunction(() => { const s = window.viewer.stats(); return s.lod.done; }, null, { timeout: 120000 });
    await page.waitForTimeout(300);
    const st = await page.evaluate(() => window.viewer.stats());
    // close up on the middle of a handrail
    const rail = (await els(page)).find((e) => e.category === 'Railings');
    const [[x0, y0, z0], [x1, y1, z1]] = rail.box;
    const along = (t) => [x0 + (x1 - x0) * t, (y0 + y1) / 2, (z0 + z1) / 2];
    await page.evaluate(([a, b]) => window.viewer.fitBox(a, b), [along(0.49).map((v) => v - 0.05), along(0.51).map((v) => v + 0.05)]);
    await page.waitForTimeout(300);
    let p = await page.evaluate((v) => window.viewer.project(v), along(0.495));
    let q = await page.evaluate((v) => window.viewer.project(v), along(0.505));
    await page.mouse.click(...p);
    const hit = await page.evaluate(() => window.viewer.state().selected);
    await page.keyboard.press('Escape');
    await page.click('#tb-measure');   // docked beside the view, still fitted to the same box
    [p, q] = await Promise.all([along(0.495), along(0.505)].map((v) => page.evaluate((w) => window.viewer.project(w), v)));
    await page.mouse.click(...p);
    await page.mouse.move(q[0], q[1] + 1);
    await page.mouse.move(...q);
    await page.mouse.click(...q);
    const m = (await page.evaluate(() => window.viewer.measures())).at(-1);
    await page.close();
    return { st, hit, m, rail };
  };
  const coarse = await run(() => { window.__rteLodPx = 1e9; });   // the lightest version everywhere
  const full = await run(() => { window.__rteNoLod = true; });
  assert.ok(coarse.st.batches.lods >= 4, `lighter versions made: ${coarse.st.batches.lods}`);
  assert.ok(coarse.st.triangles < full.st.triangles, `fewer triangles drawn: ${coarse.st.triangles} < ${full.st.triangles}`);
  assert.equal(coarse.hit, coarse.rail.id, 'the click hits the handrail');
  assert.equal(coarse.hit, full.hit);
  assert.ok(coarse.m && full.m, 'measured');
  assert.equal(coarse.m.d, full.m.d);
  assert.deepEqual(coarse.m.points, full.m.points);
});

test('precision: a box 20 km away measures 1234.5 mm and 16 mm exactly', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(path.join(out, 'far.html')).href);
  assert.equal(await page.evaluate(() => window.viewer.ready), true);
  await page.waitForSelector('#status', { state: 'hidden' });
  const far = (await els(page)).find((e) => e.id === 900002);
  const [lo, hi] = far.box;
  await page.click('#tb-measure');
  await page.evaluate(([a, b]) => window.viewer.fitBox(a, b), [[lo[0] - 0.2, lo[1], lo[2]], hi]);
  await page.waitForTimeout(300);
  // corners of a face, each clicked a few pixels towards the face's centre (then snapped)
  const measure = async (p, q, centre) => {
    const a = await nearCorner(page, p, centre), b = await nearCorner(page, q, centre);
    await page.mouse.click(...a);
    await page.mouse.move(b[0], b[1] + 1);
    await page.mouse.move(...b);
    await page.mouse.click(...b);
    return (await page.evaluate(() => window.viewer.measures())).at(-1);
  };
  // the long top edge of the face towards the viewer; the short edge of the end facing it
  const long = await measure([lo[0], hi[1], hi[2]], [hi[0], hi[1], hi[2]], [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, hi[2]]);
  assert.ok(Math.abs(long.d - 1.2345) < 1e-5, `length ${long.d}`);
  assert.ok(Math.abs(long.points[0][0] - 25000) < 1e-6, `20 km from the other box (Revit x 5000 + 20000): ${long.points[0]}`);
  await page.click('#m-clear');   // its dots sit on the corners the next one starts from
  // close up on the end, where the 16 mm is wide enough on screen to pick both corners
  await page.evaluate(([a, b]) => window.viewer.fitBox(a, b), [[lo[0] - 0.06, hi[1] - 0.06, lo[2] - 0.02], [lo[0] + 0.02, hi[1] + 0.02, hi[2] + 0.02]]);
  await page.waitForTimeout(300);
  const thin = await measure([lo[0], hi[1], hi[2]], [lo[0], hi[1], lo[2]], [lo[0], (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]);
  assert.ok(Math.abs(thin.d - 0.016) < 1e-5, `thickness ${thin.d}`);
  assert.deepEqual(errors, []);
  await page.close();
});
