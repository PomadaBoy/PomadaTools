// The workspace on PCs and tablets, as Dalux does it: the top bar, the tools down the left, one
// panel at a time floating over the 3D view (which keeps its size), as tall as what is in it;
// Properties floating on the right while something is selected; the Hide / Isolate / Cut bubble
// at the clicked point, clear of both; the right-click menu on the model.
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
const dir = (c) => { const d = c.position.map((v, i) => v - c.target[i]), n = Math.hypot(...d); return d.map((v) => v / n); };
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

test('a panel floats over the 3D view, one at a time, as tall as what is in it: the view keeps its size, the model under the rest can be clicked; its edge dragged, remembered', async () => {
  const { page, errors } = await open();
  const c0 = await canvas(page), cam0 = await camera(page);

  await page.click('#tb-explode');
  await settle(page);
  const ex = await box(page, '#explode');
  assert.ok(ex.height < 160, `Explode as tall as its buttons and slider: ${ex.height} px`);
  assert.ok((await box(page, '#explode-mode')).height < 44, 'the mode buttons their own height');
  assert.deepEqual(await canvas(page), c0, 'the view keeps its size');
  assert.deepEqual(await camera(page), cam0, 'the model stays where it is');
  // under the short panel: the model, not an empty panel
  const below = [ex.x + ex.width / 2, ex.y + ex.height + 60];
  assert.ok(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName === 'CANVAS', below), 'the view under it');
  assert.ok(await page.isHidden('#dock-grip') || (await box(page, '#dock-grip')).height <= ex.height + 1, 'the edge\'s grip only as tall as the panel');

  // one at a time: Filter takes Explode's place; a long one stops above the hint
  await page.click('#tb-filter');
  assert.ok(await page.isHidden('#explode'));
  assert.equal(await page.getAttribute('#tb-explode', 'aria-expanded'), 'false');
  await settle(page);
  const f = await box(page, '#filter'), hint = await box(page, '#hint');
  assert.ok(f.y + f.height <= hint.y, 'above the hint');
  assert.ok(f.height > 400, 'as tall as there is room for its list');

  // the panel's edge dragged: wider; remembered
  const g = await box(page, '#dock-grip'), w0 = (await box(page, '#side')).width;
  assert.ok(Math.abs(g.height - (await box(page, '#side')).height) <= 1, 'the grip as tall as the panel');
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + g.width / 2 + 60, g.y + g.height / 2, { steps: 4 });
  await page.mouse.up();
  await settle(page);
  assert.ok(Math.abs((await box(page, '#side')).width - (w0 + 60)) <= 1, 'the panel 60 px wider');
  assert.deepEqual(await canvas(page), c0, 'the view still its size');

  // Quantities along the bottom: the panel stops above it
  await page.click('#tb-qto');
  await settle(page);
  assert.ok(!overlap(await box(page, '#filter'), await box(page, '#qto')), 'the filter clear of the table');

  // after a reload the panel opens as wide as it was dragged
  await page.reload();
  await page.waitForSelector('#status', { state: 'hidden' });
  await page.click('#tb-colour');
  assert.ok(Math.abs((await box(page, '#side')).width - (w0 + 60)) <= 1, 'remembered');
  assert.deepEqual(errors, []);
  await page.close();
});

test('the window resized: the view stays fitted to the whole model, from the same side, until the camera is moved', async () => {
  const { page, errors } = await open();
  assert.ok(await modelInView(page), 'fitted at the start');
  await page.setViewportSize({ width: 900, height: 800 });
  assert.ok(await modelInView(page), 'the model still in the narrower view');
  // moved by hand: the camera stays where it is
  const c = await canvas(page);
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
  await page.mouse.down();
  await page.mouse.move(c.x + c.width / 2 + 40, c.y + c.height / 2 + 10, { steps: 4 });
  await page.mouse.up();
  const moved = await cameraAtRest(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await settle(page);
  const now = await cameraAtRest(page);
  assert.ok(near(now.position, moved.position) && near(now.target, moved.target), 'the camera where it was left');
  // Fit model: fitted again, seen from where it was turned to, and kept fitted from that side
  await page.click('#fit');
  const fitted = await cameraAtRest(page);
  await page.setViewportSize({ width: 1000, height: 800 });
  assert.ok(await modelInView(page), 'fitted again');
  const refit = await camera(page);
  assert.ok(near(dir(refit), dir(fitted)) && near(refit.target, fitted.target), 'seen from the same side');
  assert.deepEqual(errors, []);
  await page.close();
});

test('a file opened from the start screen is fitted to the view it ends up in, not the empty page', async () => {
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
  assert.ok(c.x > 50 && c.y > 30, 'the view under the top bar and right of the tools');
  assert.ok(await modelInView(page), 'the whole model in it');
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

test('Properties: over the view while something is selected, as tall as what is in it; the bubble at the clicked point clear of it; » folds it away, its tab brings it back; remembered', async () => {
  const { page, errors } = await open();
  const c0 = await canvas(page);
  assert.ok(await page.isHidden('#panel') && await page.isHidden('#props-empty') && await page.isHidden('#props-tab'), 'nothing selected: nothing on the right');
  const e = await spot(page);
  await page.mouse.click(e.x, e.y);
  assert.equal((await state(page)).selected, e.id);
  await settle(page);
  assert.ok(await page.isVisible('#panel'));
  assert.deepEqual(await canvas(page), c0, 'the view did not move');
  const p = await box(page, '#panel');
  assert.ok(p.y + p.height < 800 - 20, `as tall as what is in it: ${p.height} px`);
  assert.ok(await page.isHidden('#panel .pactions'), 'Hide / Isolate / Cut not in Properties on a PC');
  const bar = await box(page, '#pick');
  assert.ok(bar, 'the bubble at the clicked point');
  assert.ok(!overlap(bar, p), 'clear of Properties');
  // folded away: the selection and the bubble stay
  await page.click('#panel [data-a="props-off"]');
  assert.ok(await page.isHidden('#panel') && await page.isVisible('#props-tab'));
  assert.equal((await state(page)).selected, e.id, 'still selected');
  assert.ok(await page.isVisible('#pick'));
  await page.keyboard.press('Escape');
  assert.ok(await page.isHidden('#props-tab'), 'nothing selected: no tab');
  // remembered: folded after a reload; the tab brings it back
  await page.reload();
  await page.waitForSelector('#status', { state: 'hidden' });
  await page.mouse.click(e.x, e.y);
  assert.ok(await page.isHidden('#panel') && await page.isVisible('#props-tab'));
  await page.click('#props-tab');
  assert.ok(await page.isVisible('#panel') && await page.isHidden('#props-tab'));
  assert.deepEqual(errors, []);
  await page.close();
});

/** The bubble, and the dot's middle (null when it isn't shown), in the window. */
async function bubble(page) {
  await settle(page);
  const d = await page.evaluate(() => { const e = document.querySelector('#pick-dot'), r = e.getBoundingClientRect(); return r.width && getComputedStyle(e).visibility === 'visible' ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; });
  return { bar: await box(page, '#pick'), dot: d };
}
/** Drags from a spot of the view with nothing under it: turns the model, or moves it with the right button. */
async function drag(page, dx, dy, button = 'left') {
  const c = await canvas(page), x = c.x + c.width / 2, y = c.y + c.height - 90;
  await page.mouse.move(x, y);
  await page.mouse.down({ button });
  for (let i = 1; i <= 8; i++) await page.mouse.move(x + (dx * i) / 8, y + (dy * i) / 8);
  await page.mouse.up({ button });
  await page.waitForTimeout(900);   // (as good as at rest)
}

test('Properties folded away: the bubble and the dot at the clicked point as with it open, the model turned, moved and the page loaded again too; clear of the tab, the panel on the left and Quantities', async () => {
  const { page, errors } = await open();
  const e = await spot(page), fold = '#panel [data-a="props-off"]';
  await page.waitForTimeout(450);   // (two clicks soon after each other at one place fit the view)
  await page.mouse.click(e.x, e.y);
  const open1 = await bubble(page);
  const atPoint = ({ bar, dot }, { x, y }, what) => {
    assert.ok(dot && Math.hypot(dot.x - x, dot.y - y) < 1.5, `${what}: the dot at ${JSON.stringify(dot)}, clicked at ${x}, ${y}`);
    assert.ok(Math.abs(bar.x + bar.width / 2 - x) < 1.5 && Math.abs(y - bar.y - bar.height - 18) < 1.5, `${what}: the bubble at ${JSON.stringify(bar)}, clicked at ${x}, ${y}`);
  };
  atPoint(open1, e, 'open');
  await page.click(fold);
  assert.deepEqual(await bubble(page), open1, 'folded away with it selected');
  await page.click('#props-tab');
  assert.deepEqual(await bubble(page), open1, 'and back');
  await page.click(fold);
  // turned (about the point) and moved: by the point where it is now, as with Properties open
  await drag(page, 60, 15);
  atPoint(await bubble(page), (await bubble(page)).dot, 'turned');
  await drag(page, 60, 30, 'right');
  const turned = await bubble(page);
  assert.ok(turned.dot && Math.hypot(turned.dot.x - e.x, turned.dot.y - e.y) > 40, `it went along: ${JSON.stringify(turned)}`);
  atPoint(turned, turned.dot, 'moved');
  await page.click('#props-tab');
  const back = await bubble(page);
  assert.ok(back.dot && Math.hypot(back.dot.x - turned.dot.x, back.dot.y - turned.dot.y) < 1 && Math.abs(back.bar.x - turned.bar.x) <= 1 && Math.abs(back.bar.y - turned.bar.y) <= 1, JSON.stringify([back, turned]));
  await page.click(fold);
  // loaded again folded
  await page.reload();
  await page.waitForSelector('#status', { state: 'hidden' });
  await page.mouse.click(e.x, e.y);
  assert.ok(await page.isHidden('#panel') && await page.isVisible('#props-tab'));
  atPoint(await bubble(page), e, 'loaded again');
  // the menus and the cuts from there
  await page.click('#pick .pk-more[data-act="hide"]');
  const menu = await box(page, '#pk-menu'), more = await box(page, '#pick');
  assert.ok(menu && Math.abs(menu.y - more.y - more.height) < 12 && menu.x > more.x - 5 && menu.x < more.x + more.width, `the menu under its button: ${JSON.stringify(menu)}`);
  await page.keyboard.press('Escape');
  await page.mouse.click(e.x, e.y, { button: 'right' });
  const right = await box(page, '#pk-menu');
  assert.ok(right && Math.abs(right.x - e.x) < 20 && right.y <= e.y + 20 && right.y + right.height > e.y && right.y + right.height <= 800, `the right-click menu at ${JSON.stringify(right)}`);
  await page.keyboard.press('Escape');
  await page.click('#pk-cut');
  assert.equal((await state(page)).cuts.planes.length, 1);
  await page.click('#vis-cuts');
  if (await page.isHidden('#pick')) await page.mouse.click(e.x, e.y);
  await page.click('#pick .pk-more[data-act="cut"]');
  await page.click('#pk-menu [data-scope="box"]');
  assert.ok((await state(page)).cuts.box, 'Box cut');
  await page.click('#vis-cuts');

  // the point moved to the right edge: the bubble in what was Properties' room, clear of the tab
  if (await page.isHidden('#pick')) await page.mouse.click(e.x, e.y);
  if (await page.isVisible('#side .card:not(#tools)')) await page.keyboard.press('Escape');
  if (await page.isHidden('#pick')) await page.mouse.click(e.x, e.y);
  const tab = await box(page, '#props-tab');
  let at = (await bubble(page)).dot;
  await drag(page, 1180 - at.x, 0, 'right');
  let now = await bubble(page);
  assert.ok(now.dot?.x > 1150 && now.bar.x + now.bar.width > 1200 && now.bar.x + now.bar.width <= 1280, `on the right: ${JSON.stringify(now)}`);
  // up beside the tab, and below it, near the edge
  await drag(page, 0, tab.y + tab.height / 2 + 30 - now.dot.y, 'right');
  now = await bubble(page);
  assert.ok(now.dot && !overlap(now.bar, tab), `clear of the tab: ${JSON.stringify([now, tab])}`);
  await drag(page, 1262 - now.dot.x, tab.y + tab.height + 40 - now.dot.y, 'right');
  now = await bubble(page);
  assert.ok(now.dot && !overlap(now.bar, tab), `under the tab: ${JSON.stringify([now, tab])}`);
  assert.deepEqual(errors, []);
  await page.close();
});

test('the bubble with Properties folded away keeps clear of the panel on the left and of Quantities', async () => {
  const { page, errors } = await open();
  await spot(page);
  await page.click('#tb-filter');
  const c = await canvas(page), sd = await box(page, '#side');
  let hit = false;
  for (let x = sd.x + sd.width + 4; x < sd.x + sd.width + 300 && !hit; x += 6) { await page.mouse.click(x, c.y + c.height / 2); hit = (await state(page)).selected != null; }
  assert.ok(hit);
  await page.click('#panel [data-a="props-off"]');
  let now = await bubble(page);
  assert.ok(now.dot && !overlap(now.bar, await box(page, '#side')), `beside the filter: ${JSON.stringify(now)}`);
  await page.click('#tb-qto');
  await page.waitForSelector('#qto:not([hidden])');
  await drag(page, 0, -10, 'right').catch(() => {});
  now = await bubble(page);
  assert.ok(!overlap(now.bar, await box(page, '#qto')), 'over Quantities');
  assert.deepEqual(errors, []);
  await page.close();
});

test('the bubble keeps clear of the panel on the left where the panel reaches; under a short one it may go there', async () => {
  const { page, errors } = await open();
  // just right of the panel, across the middle of the view: an element there
  const hit = async () => {
    const sd = await box(page, '#side'), c = await canvas(page);
    for (let x = sd.x + sd.width + 4; x < sd.x + sd.width + 300; x += 6) {
      await page.mouse.click(x, c.y + c.height / 2);
      if ((await state(page)).selected != null) return sd;
    }
    throw new Error('no element right of the panel');
  };
  await page.click('#tb-filter');
  let sd = await hit();
  let bar = await box(page, '#pick');
  assert.ok(bar.x >= sd.x + sd.width, 'beside the filter, not over it');
  await page.keyboard.press('Escape');
  // Explode is short: the bubble, well below it, takes its place centred on the point
  await page.click('#tb-explode');
  await settle(page);
  sd = await hit();
  bar = await box(page, '#pick');
  assert.ok(bar.x < sd.x + sd.width, 'under the short panel');
  assert.ok(!overlap(bar, await box(page, '#explode')), 'not over it');
  assert.deepEqual(errors, []);
  await page.close();
});

test('Properties on a narrower PC screen: the panel on the left narrows to stay clear of it; the Filter\'s rows, IDs and buttons keep inside it', async () => {
  const { page, errors } = await open({ width: 800, height: 700 });
  await page.click('#tb-filter');
  const e = await spot(page);
  await page.mouse.click(e.x, e.y);
  assert.equal((await state(page)).selected, e.id);
  await settle(page);
  assert.ok(await page.isVisible('#panel'));
  assert.ok(!overlap(await box(page, '#filter'), await box(page, '#panel')), 'the filter narrower, clear of the parameters');
  assert.ok((await box(page, '#filter')).width >= 220, 'not narrower than 220 px');
  // what is in it keeps inside it, a long name shortened: each element's ID, the buttons, a property's values and counts
  await page.click('#f-facets details.facet summary');
  const fits = () => page.evaluate(() => {
    const f = document.querySelector('#filter').getBoundingClientRect(), body = document.querySelector('#filter .f-body');
    const inside = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.left >= f.left - 0.5 && r.right <= f.right + 0.5; };
    const ids = [...document.querySelectorAll('#f-list li button code')], counts = [...document.querySelectorAll('#f-facets .fl .c')];
    const names = [...document.querySelectorAll('#f-list li button .nm, #f-list li button .cat')];
    return {
      over: body.scrollWidth - body.clientWidth, ids: ids.length, idsOut: ids.filter((c) => !inside(c)).length,
      counts: counts.length, countsOut: counts.filter((c) => !inside(c)).length,
      buttons: ['#f-search', '#f-mode', '#f-add', '#f-set', '#f-copy', '#f-clear', '#f-close'].filter((x) => !inside(document.querySelector(x))),
      shortened: names.filter((n) => n.scrollWidth > n.clientWidth + 0.5).length,
    };
  });
  let fit = await fits();
  assert.ok(fit.ids > 5 && fit.counts > 0, JSON.stringify(fit));
  assert.deepEqual([fit.over, fit.idsOut, fit.countsOut, fit.buttons], [0, 0, 0, []], JSON.stringify(fit));
  // narrower still: the names shorten, the IDs stay
  await page.setViewportSize({ width: 740, height: 700 });
  await settle(page);
  fit = await fits();
  assert.deepEqual([fit.over, fit.idsOut, fit.countsOut, fit.buttons], [0, 0, 0, []], JSON.stringify(fit));
  assert.ok(fit.shortened > 0, `some too long for it now: shortened (${JSON.stringify(fit)})`);
  assert.deepEqual(errors, []);
  await page.close();
});

test('right-click on the model: the element under it selected, a menu at the pointer (Zoom to, Hide, Isolate, Cut; Show all when something is hidden), the bubble away until it closes; a right-drag pans without it', async () => {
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
  // the menu alone: the bubble away while it is open; closed (Esc), the bubble back, the element still selected
  assert.equal(await page.isVisible('#pick'), false, 'no bubble beside the menu');
  await page.keyboard.press('Escape');
  assert.ok(await page.isHidden('#pk-menu'));
  assert.equal(await page.isVisible('#pick'), true, 'the bubble back');
  assert.equal((await state(page)).selected, e.id);
  await page.mouse.click(x, y, { button: 'right' });   // the element selected already: the bubble away again
  assert.ok(await page.isVisible('#pk-menu'));
  assert.equal(await page.isVisible('#pick'), false);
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
  assert.equal(await page.isVisible('#pick'), true, 'Zoom to: the bubble back by it');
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

test('a phone held sideways, a low window: the tools are under the top bar, and those there is no room for are scrolled to', async () => {
  for (const viewport of [{ width: 812, height: 375 }, { width: 1280, height: 480 }]) {
    const { page, errors } = await open(viewport);
    const head = await page.locator('#head').boundingBox(), rail = await page.locator('#tools').boundingBox();
    assert.ok(rail.y >= head.y + head.height && rail.y + rail.height <= viewport.height, `${JSON.stringify(viewport)}: ${JSON.stringify(rail)}`);
    for (const id of ['files', 'areas', 'clashes', 'views']) {
      await page.click(`#tb-${id}`);   // (scrolled into view when it is not)
      assert.equal(await page.isVisible(`#${id}`), true, id);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  // with room for all of them it is as tall as they are
  const { page } = await open({ width: 1280, height: 800 });
  assert.ok((await page.locator('#tools').boundingBox()).height < 600);
  await page.close();
});

test('a network that lets the request for the typefaces hang holds nothing up', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }), asked = [];
  let let_go = null;
  const held = new Promise((r) => { let_go = r; });
  await page.route(/^https?:/, async (route) => { asked.push(new URL(route.request().url()).host); await held; await route.abort().catch(() => {}); });
  await page.goto(pathToFileURL(html).href, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.viewer?.models().length > 0, null, { timeout: 15000 });
  await page.waitForSelector('#status', { state: 'hidden' });
  await page.click('#tb-files');
  assert.equal(await page.isVisible('#files'), true);
  await page.waitForFunction(() => document.querySelector('link[href*="fonts.googleapis.com"]'));
  assert.deepEqual(asked, ['fonts.googleapis.com']);
  let_go();
  await page.close();
});
