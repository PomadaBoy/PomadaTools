// The docked workspace on PCs and tablets: the top bar, the tools down the left, one panel at a
// time docked beside the 3D view (which makes room, and stays fitted until it is moved),
// Properties docked on the right on wide screens, and the right-click menu on the model.
//   dotnet test ../tests/RevitThreeExport.Tests && node --test test/layout.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const html = path.join(here, '..', '..', 'tests', 'out', 'synthetic.html');
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

let browser;
before(async () => { browser = await chromium.launch({ args }); });
after(async () => { await browser?.close(); });

async function open(viewport = { width: 1280, height: 800 }) {
  const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(html).href);
  assert.equal(await page.evaluate(() => window.viewer.ready), true);
  await page.waitForSelector('#status', { state: 'hidden' });
  return { page, errors };
}
const state = (page) => page.evaluate(() => window.viewer.state());
const box = (page, sel) => page.locator(sel).boundingBox();
const canvas = (page) => box(page, '#viewport canvas');
/** Two frames: the page has laid out what changed and its resize observers have run. */
const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const camera = (page) => page.evaluate(() => window.viewer.camera());
/** The camera once it has come to rest (a drag's damping run out). */
async function cameraAtRest(page) {
  let a = await camera(page);
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(100);
    const b = await camera(page);
    if (JSON.stringify(a) === JSON.stringify(b)) return b;
    a = b;
  }
  return a;
}
const overlap = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
/** A spot across the middle of the view with an element under it: { x, y, id }; nothing left selected. */
async function spot(page) {
  const c = await canvas(page);
  for (let f = 0.3; f <= 0.7; f += 0.02) {
    const x = c.x + c.width * f, y = c.y + c.height / 2;
    await page.mouse.click(x, y);
    const id = (await state(page)).selected;
    if (id != null) { await page.keyboard.press('Escape'); return { x, y, id }; }
  }
  throw new Error('no element across the middle of the view');
}
const near = (a, b, eps = 1e-9) => a.every((v, i) => Math.abs(v - b[i]) < eps);

/** Whether all of the model is inside the 3D view: the corners of its box, where they are drawn now. */
async function modelInView(page) {
  await settle(page);
  const all = await page.evaluate(() => window.viewer.elements());
  const lo = [0, 1, 2].map((i) => Math.min(...all.map((e) => e.box[0][i])));
  const hi = [0, 1, 2].map((i) => Math.max(...all.map((e) => e.box[1][i])));
  const corners = [];
  for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) corners.push([x, y, z]);
  const c = await canvas(page);
  const pts = await page.evaluate((list) => list.map((p) => window.viewer.project(p)), corners);
  return pts.every(([x, y]) => x >= c.x - 0.5 && x <= c.x + c.width + 0.5 && y >= c.y - 0.5 && y <= c.y + c.height + 0.5);
}

test('a panel docks beside the 3D view, one at a time: the view makes room and stays fitted until it is moved; its edge dragged, remembered', async () => {
  const { page, errors } = await open();
  const c0 = await canvas(page);
  assert.ok(await modelInView(page), 'fitted at the start');

  await page.click('#tb-filter');
  await settle(page);
  const f = await box(page, '#filter'), c1 = await canvas(page);
  assert.ok(c1.x >= f.x + f.width, 'the view starts beside the panel');
  assert.ok(Math.abs(c1.x + c1.width - (c0.x + c0.width)) < 1 && c1.width < c0.width - 300, `narrower, from the left: ${c0.width} → ${c1.width}`);
  assert.ok(await modelInView(page), 'the model still fits the narrower view');

  // one at a time: Colour takes Filter's place
  await page.click('#tb-colour');
  assert.ok(await page.isHidden('#filter'));
  assert.ok(await page.isVisible('#colour'));
  assert.equal(await page.getAttribute('#tb-filter', 'aria-expanded'), 'false');

  // the panel's edge dragged: wider, the view narrower by as much, still fitted; remembered
  const g = await box(page, '#dock-grip'), w0 = (await box(page, '#side')).width, c2 = await canvas(page);
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + g.width / 2 + 60, g.y + g.height / 2, { steps: 4 });
  await page.mouse.up();
  await settle(page);
  assert.ok(Math.abs((await box(page, '#side')).width - (w0 + 60)) <= 1, 'the panel 60 px wider');
  assert.ok(Math.abs((await canvas(page)).x - (c2.x + 60)) <= 1, 'the view starts 60 px further right');
  assert.ok(await modelInView(page), 'still fitted');

  // moved by hand, the camera stays where it is when the view changes size
  const c3 = await canvas(page);
  await page.mouse.move(c3.x + c3.width / 2, c3.y + c3.height / 2);
  await page.mouse.down();
  await page.mouse.move(c3.x + c3.width / 2 + 40, c3.y + c3.height / 2 + 10, { steps: 4 });
  await page.mouse.up();
  const moved = await cameraAtRest(page);
  await page.click('#c-close');
  await settle(page);
  assert.ok((await canvas(page)).width > c3.width + 300, 'the view as wide as before');
  const now = await cameraAtRest(page);
  assert.ok(near(now.position, moved.position) && near(now.target, moved.target), 'the camera where it was left');
  // Fit model: fitted again (seen from where it was turned to), and kept fitted as a panel docks, from the same side
  await page.click('#fit');
  const fitted = await cameraAtRest(page);
  await page.click('#tb-views');
  assert.ok(await modelInView(page), 'fitted again beside Views');
  const dir = (c) => { const d = c.position.map((v, i) => v - c.target[i]), n = Math.hypot(...d); return d.map((v) => v / n); };
  const refit = await camera(page);
  assert.ok(near(dir(refit), dir(fitted), 1e-9) && near(refit.target, fitted.target, 1e-9), 'seen from the same side');
  assert.ok(Math.hypot(...refit.position.map((v, i) => v - refit.target[i])) > Math.hypot(...fitted.position.map((v, i) => v - fitted.target[i])), 'from further, for the narrower view');

  // after a reload the panel opens as wide as it was dragged
  await page.reload();
  await page.waitForSelector('#status', { state: 'hidden' });
  await page.click('#tb-colour');
  assert.ok(Math.abs((await box(page, '#side')).width - (w0 + 60)) <= 1, 'remembered');
  assert.deepEqual(errors, []);
  await page.close();
});

test('a file opened from the start screen is fitted to the view it ends up in (with Properties docked), not the empty page', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(path.join(here, '..', 'dist', 'pb-viewer', 'index.html')).href);
  await page.waitForSelector('#start:not([hidden])');
  await page.setInputFiles('#start-input', path.join(here, '..', '..', 'tests', 'out', 'synthetic.glb'));
  assert.equal(await page.evaluate(() => window.viewer.ready), true);
  await page.waitForSelector('#status', { state: 'hidden' });
  const c = await canvas(page);
  assert.ok(c.x > 50 && c.x + c.width < 1280 - 300, 'the view between the tools and Properties');
  assert.ok(await modelInView(page), 'the whole model in it');
  assert.deepEqual(errors, []);
  await page.close();
});

test('zoomed to a box as a panel docks: fitted to the view as it is then (narrower), not as it was', async () => {
  const { page, errors } = await open();
  const all = await page.evaluate(() => window.viewer.elements());
  const lo = [0, 1, 2].map((i) => Math.min(...all.map((e) => e.box[0][i])));
  const hi = [0, 1, 2].map((i) => Math.max(...all.map((e) => e.box[1][i])));
  // a wide, flat box: the bottom of the model, all of its length and width
  const b = [lo, [hi[0], lo[1] + 0.5, hi[2]]];
  // in one go, before the page has seen the view change size
  await page.evaluate(([a, c]) => { document.querySelector('#tb-filter').click(); window.viewer.fitBox(a, c); }, b);
  await settle(page);
  const cv = await canvas(page);
  const corners = [];
  for (const x of [b[0][0], b[1][0]]) for (const y of [b[0][1], b[1][1]]) for (const z of [b[0][2], b[1][2]]) corners.push([x, y, z]);
  const pts = await page.evaluate((list) => list.map((q) => window.viewer.project(q)), corners);
  assert.ok(pts.every(([x, y]) => x >= cv.x - 0.5 && x <= cv.x + cv.width + 0.5 && y >= cv.y - 0.5 && y <= cv.y + cv.height + 0.5), 'all of the box in the narrower view');
  assert.deepEqual(errors, []);
  await page.close();
});

test('the top bar keeps its height when what is hidden shows in it: the 3D view stays put', async () => {
  const { page, errors } = await open();
  const c0 = await canvas(page), h0 = await box(page, '#head');
  const e = await spot(page);
  await page.mouse.click(e.x, e.y);
  assert.equal((await state(page)).selected, e.id);
  await page.keyboard.press('h');
  await page.keyboard.press('h');
  assert.equal((await state(page)).hidden, 1);
  assert.ok(await page.isVisible('#head #vis'), 'Hidden: 1 element, Undo, Show all in the top bar');
  await settle(page);
  assert.deepEqual(await box(page, '#head'), h0, 'the bar as it was');
  assert.deepEqual(await canvas(page), c0, 'the view where it was');
  assert.deepEqual(errors, []);
  await page.close();
});

test('Properties on a wide screen: docked with nothing selected, so the view does not jump; » folds it away, its tab brings it back; remembered', async () => {
  const { page, errors } = await open();
  assert.ok(await page.isVisible('#props-empty'));
  assert.match(await page.textContent('#props-empty'), /Nothing selected/);
  const p = await box(page, '#props-empty'), c0 = await canvas(page);
  assert.ok(c0.x + c0.width <= p.x, 'the view beside it');
  const e = await spot(page);
  await page.mouse.click(e.x, e.y);
  assert.equal((await state(page)).selected, e.id);
  assert.ok(await page.isVisible('#panel') && await page.isHidden('#props-empty'), 'the element\'s parameters in its place');
  await settle(page);
  assert.deepEqual(await canvas(page), c0, 'the view did not move');
  // folded away: the view reaches the right edge, the selection stays
  await page.click('#panel [data-a="props-off"]');
  await settle(page);
  assert.ok(await page.isHidden('#panel') && await page.isVisible('#props-tab'));
  const c1 = await canvas(page);
  assert.ok(c1.x + c1.width > p.x + p.width - 30, 'the view wider, to the right edge');
  assert.equal((await state(page)).selected, e.id, 'still selected');
  await page.keyboard.press('Escape');
  // remembered: folded after a reload
  await page.reload();
  await page.waitForSelector('#status', { state: 'hidden' });
  assert.ok(await page.isVisible('#props-tab') && await page.isHidden('#props-empty'));
  await page.click('#props-tab');
  assert.ok(await page.isVisible('#props-empty') && await page.isHidden('#props-tab'));
  assert.deepEqual(errors, []);
  await page.close();
});

test('Properties on a narrower PC screen: over the view when something is selected; the panel docked beside it makes room', async () => {
  const { page, errors } = await open({ width: 1000, height: 700 });
  assert.ok(await page.isHidden('#props-empty'), 'nothing selected: no card');
  const c0 = await canvas(page);
  assert.ok(c0.x + c0.width > 1000 - 20, 'the view to the right edge');
  await page.click('#tb-filter');
  const e = await spot(page);
  await page.mouse.click(e.x, e.y);
  assert.equal((await state(page)).selected, e.id);
  await settle(page);
  assert.ok(await page.isVisible('#panel'));
  assert.ok(!overlap(await box(page, '#filter'), await box(page, '#panel')), 'the filter narrower, clear of the parameters');
  assert.ok((await box(page, '#filter')).width >= 220, 'not narrower than 220 px');
  assert.deepEqual(errors, []);
  await page.close();
});

test('right-click on the model: the element under it selected, a menu at the pointer (Zoom to, Hide, Isolate, Cut; Show all when something is hidden); a right-drag pans without it', async () => {
  const { page, errors } = await open();
  const e = await spot(page), { x, y } = e;
  await page.mouse.click(x, y, { button: 'right' });
  assert.equal((await state(page)).selected, e.id);
  assert.ok(await page.isVisible('#pk-menu'));
  const m = await box(page, '#pk-menu');
  assert.ok(Math.abs(m.x - x) <= 1 || m.x + m.width >= 1280 - 9, 'at the pointer (or kept on the screen)');
  assert.deepEqual(await page.$$eval('#pk-menu .pk-h', (l) => l.map((h) => h.textContent)), ['Hide', 'Isolate', 'Cut']);
  const acts = await page.$$eval('#pk-menu button', (l) => l.map((b) => `${b.dataset.act}:${b.dataset.scope}`));
  for (const a of ['zoom:zoom', 'hide:element', 'hide:category', 'isolate:element', 'isolate:type', 'cut:plane', 'cut:box']) assert.ok(acts.includes(a), a);
  assert.ok(!acts.includes('showall:all'), 'nothing hidden: no Show all');
  // Hide: this element
  await page.click('#pk-menu [data-act="hide"][data-scope="element"]');
  assert.ok(await page.isHidden('#pk-menu'));
  assert.equal((await state(page)).hidden, 1);
  // on empty space, with nothing selected: only Show all
  const c = await canvas(page);
  const empty = [c.x + c.width - 30, c.y + 30];   // sky, above the model's corner
  assert.ok(await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.tagName === 'CANVAS', empty));
  await page.keyboard.press('Escape');
  await page.mouse.click(...empty, { button: 'right' });
  assert.equal((await state(page)).selected, null, 'nothing there to select');
  assert.deepEqual(await page.$$eval('#pk-menu button', (l) => l.map((b) => b.dataset.act)), ['showall']);
  await page.click('#pk-menu [data-act="showall"]');
  assert.equal((await state(page)).hidden, 0);
  // Cut: Add cut on the clicked face
  await page.mouse.click(x, y, { button: 'right' });
  await page.click('#pk-menu [data-act="cut"][data-scope="plane"]');
  assert.equal((await state(page)).cuts.planes.length, 1);
  await page.click('#cut-list [data-a="remove"]');
  // Zoom to: the camera looks at it (found again: the Cuts panel docked beside the view)
  const e2 = await spot(page);
  const before0 = await camera(page);
  await page.mouse.click(e2.x, e2.y, { button: 'right' });
  await page.click('#pk-menu [data-act="zoom"]');
  const after0 = await cameraAtRest(page);
  assert.notDeepEqual(after0.target, before0.target, 'the camera turned to it');
  const el = (await page.evaluate(() => window.viewer.elements())).find((x) => x.id === e2.id);
  const mid = [0, 1, 2].map((i) => (el.box[0][i] + el.box[1][i]) / 2);
  assert.ok(after0.target.every((v, i) => Math.abs(v - mid[i]) < 1e-6), `looking at its middle: ${after0.target} ${mid}`);
  // a right-drag pans: no menu
  await page.keyboard.press('Escape');
  const c2 = await canvas(page);
  await page.mouse.move(c2.x + c2.width / 2, c2.y + c2.height / 2);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(c2.x + c2.width / 2 + 40, c2.y + c2.height / 2 + 20, { steps: 5 });
  await page.mouse.up({ button: 'right' });
  assert.ok(await page.isHidden('#pk-menu'), 'no menu after a pan');
  assert.notDeepEqual((await cameraAtRest(page)).target, after0.target, 'panned');
  assert.deepEqual(errors, []);
  await page.close();
});
