// For page tests: PB Viewer in headless Chromium on small exports of boxes whose volumes are known
// by heart, driven as a reader would. A test file's own folder under tests/out, so files run side by side.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { writeGlb } from '../src/ifc/glbwrite.js';
import { box } from './rooms-sample.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const APP = path.join(here, '..', 'dist', 'pb-viewer', 'index.html');
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

/** A shape without its last face: not closed. */
const opened = (g) => ({ ...g, indices: g.indices.slice(0, -6) });

/** What a test file needs, its files in tests/out/<name>: { dir, up, down, boxes, open, save }. */
export function pages(name) {
  const dir = path.join(here, '..', '..', 'tests', 'out', name);
  let browser;
  return {
    dir,
    async up() { fs.mkdirSync(dir, { recursive: true }); browser = await chromium.launch({ args }); },
    async down() { await browser?.close(); },
    /**
     * An export of boxes, metres, y up: els [{ id, name, category, at, size (or solid: another shape, with its volume), volume (null: none), params,
     * numbers, uid, material (Concrete), open: a face of it is missing, typeRef: its type in types ([{ params, numbers }], one of
     * the extras) }]; file: its file's name when that is not the document's. The path of its .glb.
     */
    boxes(document, els, { file = document, ...extras } = {}) {
      const p = path.join(dir, `${file}.glb`);
      fs.writeFileSync(p, writeGlb({
        name: document, rootExtras: { source: 'Revit', document, view: '3D', units: 'm', upAxis: 'Y', elementCount: els.length, revitOffsetMetres: [0, 0, 0], ...extras },
        geometries: els.map(({ at: [x, y, z] = [], size: [a, b, c] = [], open, solid }) => { const g = solid ?? box(x, y, z, x + a, y + b, z + c); return open ? opened(g) : g; }),
        materials: [{ name: 'Concrete', rgb: [180, 180, 180], alpha: 1 }],
        elements: els.map((e, i) => ({
          name: e.name, category: e.category ?? 'Walls', parts: [{ geometry: i, material: 0, matrix: null }],
          extras: {
            id: e.id, uniqueId: e.uid ?? `u-${e.id}`, category: e.category ?? 'Walls', family: 'Box', type: e.name, level: 'L1', materials: [e.material ?? 'Concrete'],
            ...(e.volume === null ? {} : { volume_m3: e.volume ?? e.size[0] * e.size[1] * e.size[2] }), params: e.params ?? {}, paramNumbers: e.numbers ?? {},
            ...(e.typeRef === undefined ? {} : { typeRef: e.typeRef }),
          },
        })),
      }).glb);
      return p;
    },
    /** The page with files opened from the start screen, or a saved page (url). picker: the browser asks where to save; mobile: a phone. */
    async open(files, { url = APP, viewport = { width: 1300, height: 850 }, picker = false, mobile = false } = {}) {
      const context = await browser.newContext({ viewport, reducedMotion: 'reduce', acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true } : {}) });
      const page = await context.newPage(), errors = [];
      page.on('pageerror', (e) => errors.push(String(e.stack ?? e)));
      if (!picker) await page.addInitScript(() => { window.showSaveFilePicker = undefined; });   // Save file downloads
      await page.route(/^https?:/, (r) => r.abort());
      await page.goto(pathToFileURL(url).href);
      if (files) await page.setInputFiles('#start-input', files);
      assert.equal(await page.evaluate(() => window.viewer.ready), true);
      await page.waitForSelector('#status', { state: 'hidden' });
      return Object.assign(on(page), { page, context, close: async () => { assert.deepEqual(errors, []); await context.close(); } });
    },
    /** Save (the top bar) into this folder: the file's path. */
    async save(page, file) {
      const [d] = await Promise.all([page.waitForEvent('download'), page.click('#tb-save')]);
      const p = path.join(dir, file);
      await d.saveAs(p);
      return p;
    },
  };
}

/** What a reader does on the page. */
function on(page) {
  const v = {
    /** A panel's card open (its button on the rail). */
    async card(name) { if (await page.isHidden(`#${name}`)) await page.click(`#tb-${name}`); },
    /** A click on the model at a point of it (metres, as built). */
    async clickAt(p, opts = {}) {
      const [x, y] = await page.evaluate((q) => window.viewer.project(q), p);
      await page.mouse.click(x, y, opts);
      await page.waitForTimeout(60);
    },
    look: (min, max) => page.evaluate(([a, b]) => window.viewer.fitBox(a, b), [min, max]),
    /** The section box as it is now: [min, max] in its own frame. */
    boxNow: async () => (await page.evaluate(() => window.viewer.state())).cuts.box,
    /** Where one of the section box's arrows is on the screen. */
    boxArrow: async (axis, side) => (await page.evaluate(() => window.viewer.handles())).find((h) => h.kind === 'box' && h.axis === axis && h.side === side).at,
    /** Box cut around what is at a point of the model; nothing selected then. */
    async boxCut(p) {
      await v.clickAt(p);
      await page.click('#pick .pk-more[data-act="cut"]');
      await page.click('#pk-menu [data-scope="box"]');
      await page.keyboard.press('Escape');
    },
    /** A side of the section box put at x (metres, in its frame): its arrow, in sight now, clicked and the length typed. */
    async boxSide(axis, side, x) {
      const k = 'xyz'.indexOf(axis), at = side === 'max' ? 1 : 0;
      await page.waitForTimeout(450);   // (two clicks soon after each other at one place fit the view)
      const was = (await v.boxNow())[at][k];
      await page.mouse.click(...await v.boxArrow(axis, side));
      await page.fill('#cut-move input', (side === 'max' ? x - was : was - x).toFixed(9));
      await page.press('#cut-move input', 'Enter');
      const now = (await v.boxNow())[at][k];
      assert.ok(Math.abs(now - x) < 1e-6, `the ${side} ${axis} side at ${now}, asked for ${x}`);
    },
    /** The zones cut, and what follows a moment later drawn. */
    async settled() { await page.evaluate(() => window.viewer.recut()); await page.waitForTimeout(320); },
    /** + Heights from a to b (metres). */
    async heights(a, b) {
      await v.card('zones');
      await page.click('#z-heights');
      await page.fill('#z-from', String(a));
      await page.fill('#z-to', String(b));
      await page.click('#z-form button[type="submit"]');
      await v.settled();
    },
    /** The zone called `was` renamed. */
    async rename(was, name) {
      await v.card('zones');
      const f = page.locator('#z-list .z-name').and(page.locator(`[aria-label="Name of ${was}"]`));
      await f.fill(name);
      await f.press('Enter');
      await v.settled();
    },
    /** An own parameter of the elements selected (or the zone shown), made with + Add, and a value typed into it. */
    async own(name, value, { kind = 'text', unit = '' } = {}) {
      await page.click('[data-own-act="add"]');
      await page.fill('.own-add [name="name"]', name);
      await page.selectOption('.own-add [name="kind"]', kind);
      if (unit) await page.fill('.own-add [name="unit"]', unit);
      await page.click('.own-add button[type="submit"]');
      if (value != null) await v.type(name, value);
    },
    async type(name, value) {
      const f = page.locator(`.own tr[data-name="${name}"] .own-in`);
      await f.fill(value);
      await f.press('Enter');
    },
    /** What the elements' and the parts' own values are, those that have some: key -> { name: text }. */
    values: () => page.evaluate(() => Object.fromEntries([...window.viewer.elements(), ...window.viewer.parts()].filter((e) => Object.keys(e.own).length).map((e) => [e.key, e.own]))),
    /** Key -> 'shown', 'hidden' or 'ghost', of the parts, the areas and the elements that are not cut. */
    looks: () => page.evaluate(() => Object.fromEntries([...window.viewer.zoneOf().filter((e) => !e.cut), ...window.viewer.parts(), ...window.viewer.areas()].map((e) => [e.key, e.look]))),
    /** The Quantities table open, grouped by these, with these columns: its rows, the last the total. */
    async table(groupBy, columns, scope = 'visible') {
      if (await page.isHidden('#qto')) await page.click('#tb-qto');
      for (const chips of ['#q-groups [data-g]', '#q-cols [data-c]:not(select)']) while (await page.locator(chips).count()) await page.locator(chips).first().click();
      for (const g of groupBy) { await page.fill('#q-group-add', g); await page.press('#q-group-add', 'Enter'); }
      for (const c of columns) { await page.fill('#q-col-add', c); await page.press('#q-col-add', 'Enter'); }
      await page.click(`#q-scope [data-scope="${scope}"]`);
      return v.rows();
    },
    rows: () => page.evaluate(() => window.viewer.qto().rows.map((r) => r.cells.map((c) => (typeof c === 'number' ? Number(c.toFixed(6)) : c)))),
  };
  return v;
}
