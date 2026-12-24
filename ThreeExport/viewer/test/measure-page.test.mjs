// Measure's laser and Add cut in the page, on shapes with something in them, under them or across
// a cut, on a curve and on a slope; and what a File moved does to what was measured, in the scene
// and in saved views. Opens dist/pb-viewer in headless Chromium.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { box, prism, roomsGlb } from './rooms-sample.mjs';

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'pb-viewer', 'index.html');
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const glb = (elements, name) => ({ name: `${name}.glb`, mimeType: 'model/gltf-binary', buffer: Buffer.from(roomsGlb({ elements, name })) });

let browser;
before(async () => { browser = await chromium.launch({ args }); });
after(async () => { await browser?.close(); });

async function open(...files) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.setDefaultTimeout(10000);
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(app).href);
  await page.setInputFiles('#start-input', files);
  await page.waitForFunction((n) => window.viewer.models().length === n, files.length, { timeout: 30000 });
  await page.waitForSelector('#status', { state: 'hidden' });
  return { page, errors: () => errors.filter((e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e)) };
}
/** The view put about a point (viewer axes, y up), and that point clicked. */
async function clickAt(page, p, about = 5) {
  await page.evaluate(([q, r]) => window.viewer.fitBox([q[0] - r, q[1] - 1, q[2] - r], [q[0] + r, q[1] + 1, q[2] + r]), [p, about]);
  await page.waitForTimeout(60);
  const [x, y] = await page.evaluate((q) => window.viewer.project(q), p);
  await page.mouse.move(x, y);
  await page.mouse.click(x, y);
}
async function measuring(page, mode) {
  if (await page.isHidden('#measure')) await page.click('#tb-measure');
  await page.click(`#m-mode [data-mode="${mode}"]`);
}
const measures = (page) => page.evaluate(() => window.viewer.measures());
/** The laser from a point: what the list says of it. */
async function laser(page, p, about) {
  const n = (await measures(page)).length;
  await clickAt(page, p, about);
  const all = await measures(page);
  assert.equal(all.length, n + 1, `a laser from ${p}`);
  return all.at(-1).text.detail;
}
/** Laid flat: a plan (x, -z) pulled up from y0 to y1. */
function plan(outline, y0, y1) {
  const { positions, normals, indices } = prism(outline, [], y0, y1), up = (a) => Float32Array.from(a, (_, i) => (i % 3 === 0 ? a[i] : i % 3 === 1 ? a[i + 1] : -a[i - 1]));
  return { positions: up(positions), normals: up(normals), indices };
}
/** A solid turned about an axis ('y' or 'z') and moved. */
function placed({ positions, normals, indices }, axis, angle, by = [0, 0, 0]) {
  const c = Math.cos(angle), s = Math.sin(angle), [i, j] = axis === 'z' ? [0, 1] : [2, 0];
  const turn = (a, d) => { const out = Float32Array.from(a); for (let k = 0; k < a.length; k += 3) { out[k + i] = c * a[k + i] - s * a[k + j]; out[k + j] = s * a[k + i] + c * a[k + j]; for (let m = 0; m < 3; m++) out[k + m] += d[m]; } return out; };
  return { positions: turn(positions, by), normals: turn(normals, [0, 0, 0]), indices };
}

const SLAB = { id: 1, name: 'Slab', category: 'Floors', solid: box(0, 0, 0, 10, 0.5, 8) };
const UNDER = { id: 2, name: 'Wall under it', category: 'Walls', solid: box(4, -3, 0, 4.4, 0, 8) };
const CAP = { id: 3, name: 'Cap', category: 'Floors', solid: box(20, 0, 0, 30, 1, 8) };
const LINKS = [23, 26, 28].map((x, i) => ({ id: 10 + i, name: `Link ${i}`, category: 'Structural Rebar', solid: box(x, 0.05, 0.05, x + 0.016, 0.95, 7.95) }));

test('the laser goes to the element\'s own edges and through it, whatever is cast in it or lies under it, in any order', async () => {
  for (const list of [[SLAB, UNDER, CAP, ...LINKS], [...LINKS, UNDER, CAP, SLAB]]) {
    const { page, errors } = await open(glb(list, 'Pier'));
    await measuring(page, 'laser');
    assert.equal(await laser(page, [27, 1, 4]), 'length 10.000 · width 8.000 · thickness 1.000 · clear — m');
    assert.equal(await laser(page, [4.2, 0.5, 4]), 'length 10.000 · width 8.000 · thickness 0.500 · clear — m', 'over the wall');
    assert.equal(await laser(page, [7, 0.5, 4]), 'length 10.000 · width 8.000 · thickness 0.500 · clear — m', 'beside it');
    assert.deepEqual(errors(), []);
    await page.close();
  }
});

test('a wall modelled through its columns is measured between them, flush with it or not', async () => {
  const wall = { id: 1, name: 'Wall', category: 'Walls', solid: box(0, 0, 0, 10, 3, 0.25) };
  for (const [z0, z1] of [[0, 0.25], [-0.1, 0.35]]) {
    const { page, errors } = await open(glb([wall, { id: 2, name: 'Left', category: 'Structural Columns', solid: box(0, 0, z0, 0.25, 3, z1) }, { id: 3, name: 'Right', category: 'Structural Columns', solid: box(9.75, 0, z0, 10, 3, z1) }], 'Wall'));
    await measuring(page, 'laser');
    assert.match(await laser(page, [4, 1.5, 0.25]), /^length 9\.500 · height 3\.000 · thickness 0\.250/);
    assert.deepEqual(errors(), []);
    await page.close();
  }
});

test('the laser on a slab that is cut goes to the cut, wherever it is clicked, and says so', async () => {
  const post = { id: 5, name: 'Post', category: 'Structural Columns', solid: box(6, 0, 20, 6.5, 6, 20.5) };
  const { page, errors } = await open(glb([SLAB, post], 'Slab'));
  // Add cut on the post's west face (x = 6), then turned about: x < 6 is left
  await clickAt(page, [6, 3, 20.25], 3);
  await page.click('#pk-cut');
  if (await page.isHidden('#cut-list')) await page.click('#tb-cuts');
  await page.click('#cut-list [data-a="flip"]');
  await measuring(page, 'laser');
  for (const x of [1, 4, 5.5]) {
    const said = await laser(page, [x, 0.5, 3]);
    assert.match(said, /^length 8\.000 · width 6\.000 \(to the cut\) · thickness 0\.500 · clear — m$/, `clicked at ${x}`);
  }
  // both ends of that line: the slab's edge and the cut
  const ends = (await measures(page)).at(-1).points.map((p) => Math.round(p[0] * 1000) / 1000);
  assert.ok(ends.includes(0) && ends.includes(6), ends.join(' '));
  assert.deepEqual(errors(), []);
  await page.close();
});

test('the laser on a curved deck is square to the edge beside it, however short its chords are', async () => {
  const arc = (r, n) => Array.from({ length: n + 1 }, (_, i) => [r * Math.cos((Math.PI * i) / 3 / n), r * Math.sin((Math.PI * i) / 3 / n)]);
  const { page, errors } = await open(glb([{ id: 1, name: 'Deck', category: 'Floors', solid: plan([...arc(72, 70), ...arc(60, 70).reverse()], 0, 0.5) }], 'Deck'));
  await measuring(page, 'laser');
  for (const deg of [15, 30, 45]) {
    const t = (deg * Math.PI) / 180;
    await laser(page, [68 * Math.cos(t), 0.5, -68 * Math.sin(t)], 8);
    const { along } = (await measures(page)).at(-1).info;
    assert.ok(along.some((x) => Math.abs(x.span - 12) < 0.01), `12 m wide at ${deg}°: ${along.map((x) => x.span)}`);
  }
  assert.deepEqual(errors(), []);
  await page.close();
});

test('a file moved: the laser between two files is taken again, and a view saved before shows its measurements where the file is now', async () => {
  const over = { id: 1, name: 'Slab over it', category: 'Floors', solid: box(0, 3, 0, 10, 3.5, 6) }, col = { id: 2, name: 'Column', category: 'Structural Columns', solid: box(12, 0, 3, 12.5, 4, 3.5) };
  const { page, errors } = await open(glb([SLAB], 'Below'), glb([over, col], 'Above'));
  await measuring(page, 'laser');
  assert.match(await laser(page, [5, 0.5, 5.9], 7), /clear 2\.500 m$/);
  await measuring(page, 'point');
  await clickAt(page, [12.25, 4, 3.25]);
  assert.equal((await measures(page)).at(-1).at[2], 4);
  await page.click('#tb-views');
  await page.fill('#v-name', 'Before');
  await page.press('#v-name', 'Enter');
  // the upper file 1.5 m up
  await page.click('#tb-files');
  await page.click('#fl-list li[data-key="m2"] [data-a="move"]');
  await page.fill('#fl-list .fl-move input[data-axis="2"]', '1.5');
  await page.click('#fl-list .fl-move [data-a="apply"]');
  const said = async () => (await measures(page)).map((m) => (m.kind === 'laser' ? m.text.detail.split(' · ').at(-1) : m.at[2]));
  assert.deepEqual(await said(), ['clear 4.000 m', 5.5]);
  assert.equal(await page.locator('.mlabel', { hasText: 'clear' }).textContent(), 'clear 4.000');
  await page.click('#tb-views');
  await page.click('#v-list [data-a="go"]');
  assert.deepEqual(await said(), ['clear 4.000 m', 5.5], 'the view too');
  // moved away: nothing over it any more, and the view knows it when it is shown
  await page.click('#tb-files');
  await page.click('#tb-measure');
  await page.click('#m-clear');
  await page.click('#tb-files');
  if (await page.isHidden('#fl-list .fl-move')) await page.click('#fl-list li[data-key="m2"] [data-a="move"]');
  await page.fill('#fl-list .fl-move input[data-axis="0"]', '40');
  await page.click('#fl-list .fl-move [data-a="apply"]');
  await page.click('#tb-views');
  await page.click('#v-list [data-a="go"]');
  assert.deepEqual(await said(), ['clear — m', 5.5]);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Add cut lies on the clicked face, a deck with 2.5 % crossfall and a wall 5° off the axes too', async () => {
  const fall = Math.atan(0.025), skew = (5 * Math.PI) / 180;
  const deck = { id: 1, name: 'Deck', category: 'Floors', solid: placed(box(-6, -0.3, 0, 6, 0, 20), 'z', fall) }, wall = { id: 2, name: 'Wall', category: 'Walls', solid: placed(box(-10, 0, -0.2, 10, 3, 0.2), 'y', skew, [60, 0, 0]) };
  const { page, errors } = await open(glb([deck, wall], 'Site'));
  const flat = (k) => [60 + 0.2 * Math.sin(skew) + k * Math.cos(skew), 1.5, 0.2 * Math.cos(skew) - k * Math.sin(skew)];
  for (const [what, p, ends] of [
    ['deck', [0, 0, 10], [[-6 * Math.cos(fall), -6 * Math.sin(fall), 10], [6 * Math.cos(fall), 6 * Math.sin(fall), 10]]],
    ['wall', flat(0), [flat(-10), flat(10)]],
  ]) {
    await page.keyboard.press('Escape');
    await clickAt(page, p, 10);
    await page.click('#pk-cut');
    const { normal, constant } = await page.evaluate(() => window.viewer.state().cuts.planes.at(-1));
    // on the face, and 1 mm past it, so it stays drawn: at both ends of it
    for (const e of ends) assert.ok(Math.abs(e.reduce((q, x, i) => q + x * normal[i], constant) - 0.001) < 1e-4, `${what}: ${e.reduce((q, x, i) => q + x * normal[i], constant)}`);
    await page.click('#vis-cuts');
  }
  assert.deepEqual(errors(), []);
  await page.close();
});

test('an arrow dragged: the Cuts panel says the same as the pointer, and its slider and turn field follow, one just typed in too; 1,500 typed in mm is a millimetre and a half, 1 500 a metre and a half', async () => {
  const { page, errors } = await open(glb([{ ...SLAB, solid: box(0, 0, 0, 10, 2, 8) }], 'Slab'));
  const handle = async (pick) => (await page.evaluate(() => window.viewer.handles())).find(pick);
  /** An arrow dragged by so many pixels, freely (Shift); what the pointer's label said. */
  const drag = async (pick, dx, dy) => {
    await page.waitForTimeout(450);   // (two clicks soon after each other at one place fit the view)
    const [x, y] = (await handle(pick)).at;
    await page.keyboard.down('Shift');
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(x + (dx * i) / 6, y + (dy * i) / 6);
    const said = await page.textContent('#cut-tip');
    await page.mouse.up();
    await page.keyboard.up('Shift');
    return said;
  };
  await clickAt(page, [5, 2, 4]);
  await page.click('#pk-cut');
  await page.keyboard.press('Escape');   // nothing selected: its bubble would lie on the arrow
  const slider = page.locator('#cut-list input[type="range"]');
  await slider.focus();
  for (const dy of [30, -50]) {
    const said = await drag((h) => h.kind === 'plane', 0, dy);
    assert.match(said, dy > 0 ? /^−/ : /^\+/, 'in is −, out is +');
  }
  const { offset } = await page.evaluate(() => window.viewer.state().cuts.planes[0]);
  assert.ok(Math.abs(Number(await slider.inputValue()) - offset) <= 0.0051, 'the slider follows with the focus on it');
  const start = await page.textContent('#cut-list output'), said = await drag((h) => h.kind === 'plane', 0, 40), num = (s) => Number(s.replace('−', '-').replace(' m', ''));
  const end = await page.textContent('#cut-list output');
  assert.ok(Math.abs(num(end) - num(start) - num(said)) < 0.0021, `from ${start} to ${end}, the pointer said ${said}`);
  await page.click('#vis-cuts');

  await page.keyboard.press('Escape');
  await clickAt(page, [5, 2, 4]);
  await page.click('#pick .pk-more[data-act="cut"]');
  await page.click('#pk-menu [data-scope="box"]');
  await page.evaluate(() => window.viewer.fitBox([-6, -6, -6], [16, 8, 14]));
  const turn = page.locator('#cut-list li[data-id="box"] input'), angle = () => page.evaluate(() => window.viewer.state().cuts.boxAngle);
  await turn.fill('30');
  assert.ok(Math.abs(await angle() - 30) < 1e-6);
  await turn.fill('30.');
  await drag((h) => h.axis === 'turn', 60, 40);
  assert.ok(Math.abs(Number(await turn.inputValue()) - await angle()) <= 0.0051, `${await turn.inputValue()} for ${await angle()}`);
  // a side moved by a length typed
  await page.click('#settings-toggle');
  await page.selectOption('#set-units select >> nth=0', 'mm');
  await page.keyboard.press('Escape');
  const top = async () => (await page.evaluate(() => window.viewer.state().cuts.box))[1][1];
  for (const [text, by] of [['1,500', 0.0015], ['1 500', 1.5]]) {
    const was = await top();
    await page.mouse.click(...(await handle((h) => h.axis === 'y' && h.side === 'max')).at);
    await page.fill('#cut-move input', text);
    await page.press('#cut-move input', 'Enter');
    assert.ok(Math.abs(await top() - was - by) < 1e-6, `${text}: ${await top() - was}`);
    await page.waitForTimeout(450);   // (two clicks soon after each other at one place fit the view)
  }
  assert.deepEqual(errors(), []);
  await page.close();
});
