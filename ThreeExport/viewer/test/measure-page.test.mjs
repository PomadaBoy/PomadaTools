// Measure's laser and Add cut in the page, on shapes with something in them, under them or across
// a cut, on a curve and on a slope; and what a File moved does to what was measured, in the scene
// and in saved views. Opens dist/pb-viewer in headless Chromium.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch } from './browser.mjs';
import { box, prism, roomsGlb } from './rooms-sample.mjs';

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'pb-viewer', 'index.html');
const glb = (elements, name) => ({ name: `${name}.glb`, mimeType: 'model/gltf-binary', buffer: Buffer.from(roomsGlb({ elements, name })) });

let browser;
before(async () => { browser = await launch(); });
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
/** The view put about a point (viewer axes, y up), and that point clicked; about null: in the view as it is. */
async function clickAt(page, p, about = 5) {
  if (about) await page.evaluate(([q, r]) => window.viewer.fitBox([q[0] - r, q[1] - 1, q[2] - r], [q[0] + r, q[1] + 1, q[2] + r]), [p, about]);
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

/**
 * A road as a closed solid, 24 x 8 m and 0.3 thick, the middle of its top at z = 0: h(x), its height; skew: both ends slanted
 * by so many degrees; bend: its radius in plan. fan: its top as triangles from the middle of one side, else in strips.
 */
function road({ L = 24, W = 8, n = 8, t = 0.3, h = () => 0, skew = 0, bend = 0, fan = true } = {}) {
  const k = Math.tan((skew * Math.PI) / 180), l = -W / 2, r = W / 2, m = n / 2, out = [];
  const P = (i, z, y = 0) => { const x = (i * L) / n + (z - l) * k, a = bend && x / bend, R = bend + z; return bend ? [R * Math.sin(a), h(x) + y, R * Math.cos(a) - bend] : [x, h(x) + y, z]; };
  const put = (a, b, c) => out.push([a, b, c]), quad = (a, b, c, d) => { put(a, b, c); put(a, c, d); };
  for (const [y, up] of [[0, true], [-t, false]]) {
    const tri = (a, b, c) => (up ? put(a, b, c) : put(a, c, b));
    if (!fan) for (let i = 0; i < n; i++) { tri(P(i, l, y), P(i, r, y), P(i + 1, l, y)); tri(P(i + 1, l, y), P(i, r, y), P(i + 1, r, y)); }
    else for (let i = 0; i < n; i++) { tri(P(i, l, y), P(m, r, y), P(i + 1, l, y)); tri(P(i, r, y), P(i + 1, r, y), P(i < m ? 0 : n, l, y)); }
  }
  for (let i = 0; i < n; i++) { quad(P(i, r), P(i, r, -t), P(i + 1, r, -t), P(i + 1, r)); quad(P(i, l), P(i + 1, l), P(i + 1, l, -t), P(i, l, -t)); }
  quad(P(0, l), P(0, l, -t), P(0, r, -t), P(0, r));
  quad(P(n, l), P(n, r), P(n, r, -t), P(n, l, -t));
  const normals = out.flatMap(([a, b, c]) => { const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]), q = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], s = Math.hypot(...q); return [1, 2, 3].flatMap(() => q.map((v) => v / s)); });
  return { positions: Float32Array.from(out.flat(2)), normals: Float32Array.from(normals), indices: Uint32Array.from({ length: 3 * out.length }, (_, i) => i) };
}
const CREST = (x) => 0.02 * x - (x * x) / 2000, SAG = (x) => 0.02 * x + (x * x) / 2000;   // rises 2 %, radius 1000 m
/** The laser at the plan point (x, z) of a road whose top is h high there: "length x width", so many decimals. */
async function lengths(page, x, z, h, digits = [2, 3]) {
  await laser(page, [x, h, z], 6);
  const { along } = (await measures(page)).at(-1).info;
  return along.map((a, i) => a.span?.toFixed(digits[i])).join(' × ');
}

test('the laser on a road rounded in height goes along it and straight across, wherever it is clicked: its triangles a fan or strips, rounded up or down', async () => {
  for (const [h, fan] of [[CREST, true], [CREST, false], [SAG, true], [SAG, false]]) {
    const { page, errors } = await open(glb([{ id: 1, name: 'Road', category: 'Roads', solid: road({ h, fan }) }], 'Road'));
    await measuring(page, 'laser');
    const is = h === CREST ? '24.00 × 8.000' : '24.01 × 8.000';   // (along the top, which rises to 4.4 % there)
    for (const [x, z] of [[3, 0], [6, 0], [9, 1], [12, 0], [18, 0], [21, -3], [0.5, 2]]) {
      assert.equal(await lengths(page, x, z, h(x)), is, `${h === CREST ? 'up' : 'down'}, ${fan ? 'a fan' : 'strips'}, clicked at ${x}, ${z}`);
    }
    assert.deepEqual(errors(), []);
    await page.close();
  }
});

test('the laser near a slanted end goes along the long side; the width there ends at that end', async () => {
  const { page, errors } = await open(glb([{ id: 1, name: 'Road', category: 'Roads', solid: road({ skew: 30 }) }], 'Road'));
  await measuring(page, 'laser');
  for (const [x, z, is] of [[3, 0, '24.000 × 5.196'], [6, 1, '24.000 × 8.000'], [14, 0, '24.000 × 8.000'], [25, 1, '24.000 × 6.268']]) {
    assert.equal(await lengths(page, x, z, 0, [3, 3]), is, `clicked at ${x}, ${z}`);
  }
  assert.deepEqual(errors(), []);
  await page.close();
});

test('the laser on a road rounded in height and curved in plan is 8 m wide everywhere; its lines end on the road\'s edges', async () => {
  const solid = road({ h: CREST, bend: 60, n: 24 }), at = (x, z) => [(60 + z) * Math.sin(x / 60), (60 + z) * Math.cos(x / 60) - 60];
  const { page, errors } = await open(glb([{ id: 1, name: 'Road', category: 'Roads', solid }], 'Road'));
  await measuring(page, 'laser');
  for (const [x, z] of [[2.2, 0], [6.4, 1], [12.5, -2], [18.4, 0], [22.3, 1]]) {
    const [X, Z] = at(x, z);
    const [, width] = (await lengths(page, X, Z, CREST(x))).split(' × ').map(Number);
    assert.ok(Math.abs(width - 8) < 0.005, `clicked ${x} m along: ${width}`);
    // the width's two ends: on the top's edges, 4 m from the middle and at its height
    const { beams, anchors } = (await page.evaluate(() => window.viewer.capture())).measures.at(-1), w = beams.find((b) => b.label === 'width');
    for (const [X1, Y1, Z1] of [anchors[w.from].p, anchors[w.to].p]) {
      const R = Math.hypot(X1, Z1 + 60), s = Math.atan2(X1, Z1 + 60) * 60;
      assert.ok(Math.abs(Math.abs(R - 60) - 4) < 0.01 && Math.abs(Y1 - CREST(s)) < 0.02, `an end at ${R - 60}, ${Y1} for ${CREST(s)}`);
    }
  }
  assert.deepEqual(errors(), []);
  await page.close();
});

test('on a rounded road the laser still stops at what stands on it and at a cut; its file moved, it is taken again by the same rule', async () => {
  const post = { id: 3, name: 'Post', category: 'Structural Columns', solid: box(10, 0, 20, 10.5, 6, 20.5) };
  const wall = { id: 2, name: 'Wall on it', category: 'Walls', solid: box(18, CREST(18) - 0.01, -4, 18.3, 1.2, 4) };
  const { page, errors } = await open(glb([{ id: 1, name: 'Road', category: 'Roads', solid: road({ h: CREST }) }, post], 'Road'), glb([wall], 'Wall'));
  await measuring(page, 'laser');
  assert.equal(await lengths(page, 2, 0, CREST(2)), '18.00 × 8.000', 'up to the wall');
  assert.equal(await lengths(page, 21, 1, CREST(21)), '8.00 × 5.700', 'behind it, across is the longer way');
  // the wall's file 3 m on, then the road's too: the same rule, not the triangle's edge
  const move = async (key, axis, by) => {
    if (await page.isHidden('#files')) await page.click('#tb-files');
    if (!await page.isVisible(`#fl-list li[data-key="${key}"] .fl-move`)) await page.click(`#fl-list li[data-key="${key}"] [data-a="move"]`);
    await page.fill(`#fl-list li[data-key="${key}"] .fl-move input[data-axis="${axis}"]`, String(by));
    await page.click(`#fl-list li[data-key="${key}"] .fl-move [data-a="apply"]`);
  };
  const said = async () => (await measures(page))[0].info.along.map((a) => a.span.toFixed(2));
  await move('m2', 0, 3);
  assert.deepEqual(await said(), ['21.00', '8.00']);
  await move('m2', 2, 50);
  assert.deepEqual(await said(), ['24.00', '8.00'], 'nothing on it any more');
  await move('m1', 1, 7);
  assert.deepEqual(await said(), ['24.00', '8.00'], 'the road moved');
  await move('m1', 1, 0);
  // Add cut on the post's west face (x = 10), then turned about: x < 10 is left
  await page.click('#tb-measure');
  await page.click('#m-clear');
  await page.keyboard.press('Escape');
  await clickAt(page, [10, 3, 20.25], 3);
  await page.click('#pk-cut');
  if (await page.isHidden('#cut-list')) await page.click('#tb-cuts');
  await page.click('#cut-list [data-a="flip"]');
  await page.keyboard.press('Escape');
  await measuring(page, 'laser');
  for (const x of [2, 7]) assert.match(await laser(page, [x, CREST(x), 1], 5), /^length 10\.00\d \(to the cut\) · width 8\.000 /, `clicked at ${x}`);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('a crowned road with kerbs of its own is measured from outside to outside, whichever side of the crown is clicked', async () => {
  const solid = prism([[0, 0], [8, 0], [8, 0.45], [7.8, 0.45], [7.8, 0.3], [4, 0.395], [0.2, 0.3], [0.2, 0.45], [0, 0.45]], [], 0, 24);   // 2.5 % both ways
  const { page, errors } = await open(glb([{ id: 1, name: 'Road', category: 'Roads', solid }], 'Road'));
  await measuring(page, 'laser');
  for (const [x, z] of [[1, 3], [3.5, 12], [6, 20]]) assert.match(await laser(page, [x, 0.395 - Math.abs(x - 4) * 0.025, z], 6), /^length 24\.000 · width 8\.00[0-4] · /, `clicked at ${x}, ${z}`);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('the laser goes on over joints sawn across a rounded road, narrow or 1 m wide, and past the sides of a plate 8 mm thick', async () => {
  const y = (x) => { const i = Math.min(19, Math.floor(x / 3)) * 3; return CREST(i) + ((CREST(i + 3) - CREST(i)) * (x - i)) / 3; };
  /** 60 x 8 m, t thick, with joints 0.1 m deep at those x. */
  const long = (t, joints, wide) => {
    const top = [], low = [];
    for (let x = 0; x <= 60; x += 3) {
      top.push([x, y(x)]);
      low.push([x, y(x) - t]);
      for (const j of joints) if (j > x && j < x + 3) top.push([j, y(j)], [j, y(j) - 0.1], [j + wide, y(j + wide) - 0.1], [j + wide, y(j + wide)]);
    }
    return prism([...low, ...top.reverse()], [], 0, 8);
  };
  // (every 1.5 m: each piece between two joints is as good as flat)
  const close = Array.from({ length: 19 }, (_, i) => [3 * i + 1.2, 3 * i + 2.7]).flat();
  for (const [what, solid] of [['joints 50 mm wide', long(0.3, [10, 22, 34, 46], 0.05)], ['a joint every 1.5 m', long(0.3, close, 0.01)], ['joints 1 m wide', long(0.3, [10, 34], 1)], ['a plate', long(0.008, [], 0)]]) {
    const { page, errors } = await open(glb([{ id: 1, name: 'Road', category: 'Roads', solid }], 'Road'));
    await measuring(page, 'laser');
    for (const x of [1, 14, 31, 58.5]) assert.equal(await lengths(page, x, 3, y(x)), '60.01 × 8.000', `${what}, clicked at ${x}`);
    assert.deepEqual(errors(), []);
    await page.close();
  }
});

/** A deck 24 m long, its top 12 m wide: over a web 7 m wide and as deep as that, out of it by 2.5 m at both sides, 0.4 m thick there and 0.3 at the ends. crown: how much higher its middle is. */
const deck = (deep, crown = 0) => prism([[2.5, -deep], [9.5, -deep], [9.5, -0.4], [12, -0.3], [12, 0], [6, crown], [0, 0], [0, -0.3], [2.5, -0.4]], [], 0, 24);
const up = (crown) => (x) => crown * (1 - Math.abs(x - 6) / 6);

test('the laser on a deck with overhangs gives the length and the width of its whole top, over the web too', async () => {
  const box2 = prism([[2.5, -2], [9.5, -2], [9.5, -0.4], [12, -0.3], [12, 0], [0, 0], [0, -0.3], [2.5, -0.4]], [[[3, -1.8], [9, -1.8], [9, -0.25], [3, -0.25]]], 0, 24);
  const girder = prism([[4, -1.5], [8, -1.5], [8, -1.4], [6.01, -1.4], [6.01, -0.1], [12, -0.1], [12, 0], [0, 0], [0, -0.1], [5.99, -0.1], [5.99, -1.4], [4, -1.4]], [], 0, 24);
  const beam = prism([[5.7, -0.8], [6.3, -0.8], [6.3, -0.2], [12, -0.2], [12, 0], [0, 0], [0, -0.2], [5.7, -0.2]], [], 0, 24);
  const slanted = prism([[3, -2.5], [9, -2.5], [10.5, -0.4], [12, -0.25], [12, 0], [0, 0], [0, -0.25], [1.5, -0.4]], [], 0, 24);
  const haunched = prism([[0.5, -3], [11.5, -3], [11.5, -1.5], [12, -0.25], [12, 0], [0, 0], [0, -0.25], [0.5, -1.5]], [], 0, 24);
  const chamfered = prism([[2.5, -2], [9.5, -2], [9.5, -0.55], [12, -0.25], [12, -0.02], [11.98, 0], [0.02, 0], [0, -0.02], [0, -0.25], [2.5, -0.55]], [], 0, 24);
  const kerbed = prism([[2.5, -2], [9.5, -2], [9.5, -0.55], [12, -0.25], [12, 0.2], [11.7, 0.2], [11.7, 0.0075], [6, 0.15], [0.3, 0.0075], [0.3, 0.2], [0, 0.2], [0, -0.25], [2.5, -0.55]], [], 0, 24);
  const flat = () => 0, CROWN = 0.15;
  for (const [what, solid, y, xs] of [
    ['flat, 2 m deep', deck(2), flat, [6, 3, 9.2, 1, 11.5]], ['flat, 3 m deep', deck(3), flat, [6, 2.6, 1]],
    ['crowned, 2 m deep', deck(2, CROWN), up(CROWN), [5, 3, 9.2, 1]], ['crowned, 3 m deep', deck(3, CROWN), up(CROWN), [5, 3, 9.2, 1, 11.5]],
    ['a box', box2, flat, [6, 2.7, 9.3, 1]], ['an I', girder, flat, [6, 5, 1]], ['a slab with a beam under its middle', beam, flat, [6, 5.8, 2]], ['a box with slanted webs', slanted, flat, [6, 2, 10]],
    ['steep haunches', haunched, flat, [6, 0.3]], ['a chamfered edge', chamfered, flat, [6, 3, 1]], ['kerbs on a crown', kerbed, up(CROWN), [5, 3, 9.2]],
  ]) {
    const { page, errors } = await open(glb([{ id: 1, name: 'Deck', category: 'Roads', solid }], 'Deck'));
    await measuring(page, 'laser');
    for (const x of xs) for (const z of [12, 3]) assert.match(await laser(page, [x, y(x), z], 8), /^length 24\.000 · width 12\.00[0-5] · /, `${what}, clicked at ${x}, ${z}`);
    assert.deepEqual(errors(), []);
    await page.close();
  }
});

test('the laser meets an end that leans half way down still, at a chamfer or not; a kerb on an overhang is part of the width', async () => {
  const kerb = prism([[2.5, -2], [9.5, -2], [9.5, -0.4], [12, -0.3], [12, 0.15], [11.5, 0.15], [11.5, 0], [0.5, 0], [0.5, 0.15], [0, 0.15], [0, -0.3], [2.5, -0.4]], [], 0, 24);
  for (const [what, solid, xs, is] of [
    ['sides leaning in by 45°', prism([[0.6, -0.6], [9.4, -0.6], [10, 0], [0, 0]], [], 0, 24), [5, 1, 9], 'length 24.000 · width 9.400 · thickness 0.600 · clear — m'],
    ['and chamfered', prism([[0.6, -0.6], [9.4, -0.6], [9.95, -0.05], [9.9, 0], [0.1, 0], [0.05, -0.05]], [], 0, 24), [5, 1], 'length 24.000 · width 9.400 · thickness 0.600 · clear — m'],
    ['and chamfered by 10 cm', prism([[1, -1], [9, -1], [9.9, -0.1], [9.8, 0], [0.2, 0], [0.1, -0.1]], [], 0, 24), [5, 1], 'length 24.000 · width 9.000 · thickness 1.000 · clear — m'],
    ['and with kerbs', prism([[1, -1], [9, -1], [10, 0], [10, 0.15], [9.7, 0.15], [9.7, 0], [0.3, 0], [0.3, 0.15], [0, 0.15], [0, 0]], [], 0, 24), [5, 1], 'length 24.000 · width 9.000 · thickness 1.000 · clear — m'],
    ['sides leaning out', prism([[-0.6, -0.6], [10.6, -0.6], [10, 0], [0, 0]], [], 0, 24), [5, 1], 'length 24.000 · width 10.600 · thickness 0.600 · clear — m'],
    ['kerbs, over the web', kerb, [6, 3], 'length 24.000 · width 12.000 · thickness 2.000 · clear — m'],
  ]) {
    const { page, errors } = await open(glb([{ id: 1, name: 'Deck', category: 'Roads', solid }], 'Deck'));
    await measuring(page, 'laser');
    for (const x of xs) assert.equal(await laser(page, [x, 0, 12], 8), is, `${what}, clicked at ${x}`);
    assert.deepEqual(errors(), []);
    await page.close();
  }
});

test('the laser on a deck whose web comes out under its kerbs gives the deck\'s width, not the web\'s', async () => {
  /** 24 x 12 m, 2 m deep, its web from o on, kerbs 0.5 m wide and 0.15 high. */
  const kerbed = (o, crown = 0, foot = o) => prism([[foot, -2], [12 - foot, -2], [12 - o, -0.4], [12, -0.3], [12, 0.15], [11.5, 0.15], [11.5, 0], ...(crown ? [[6, crown]] : []), [0.5, 0], [0.5, 0.15], [0, 0.15], [0, -0.3], [o, -0.4]], [], 0, 24);
  const slab = (side) => prism([[0, -0.4], [12, -0.4], ...side.map(([x, y]) => [12 - x, y]), [11.5, 0.15], [11.5, 0], [0.5, 0], [0.5, 0.15], ...side.toReversed()], [], 0, 24);
  const CROWN = 0.1, crowned = (x) => CROWN * (1 - Math.abs(x - 6) / 5.5), flat = () => 0;
  for (const [what, solid, y, xs, width] of [
    ['the web 0.3 m from the edge', kerbed(0.3), flat, [6.1, 1, 11, 3], '12.000'], ['0.1 m', kerbed(0.1), flat, [6.1, 1], '12.000'], ['just where the kerb is', kerbed(0.5), flat, [6.1, 1], '12.000'], ['just inside it', kerbed(0.505), flat, [6.1, 1], '12.000'],
    ['a web that leans', kerbed(0.2, 0, 0.45), flat, [6.1, 1], '12.000'], ['on a crown', kerbed(0.3, CROWN), crowned, [5, 1, 11], '12.00[0-4]'],
    // as before: a tall wall on a bracket behind an abutment's shelf, the lowest step of stairs (0.476 m, and 0.032 more half way down its slope)
    ['a back wall', prism([[0, -3], [1.2, -3], [1.2, -1], [1.8, -0.7], [1.8, 1.2], [1.2, 1.2], [1.2, 0], [0, 0]], [], 0, 24), flat, [0.4, 0.8], '1.200'],
    ['stairs', prism([[0, -0.36], [0.476, -0.36], [0.476, -0.2], [2.076, 0.8], [2.076, 1.16], [1.4, 1.16], [1.4, 0.8], [1.12, 0.8], [1.12, 0.64], [0.84, 0.64], [0.84, 0.32], [0.56, 0.32], [0.56, 0.16], [0.28, 0.16], [0.28, 0], [0, 0]], [], 0, 24), flat, [0.14], '0.508'],
    // a sheet of 12 mm on a bracket beside a parapet's top
    ['a sheet beside the top', prism([[0, -0.7], [0.48, -0.7], [0.48, -0.1], [0.492, -0.1], [0.492, 0.04], [0.48, 0.04], [0.48, 0], [0, 0]], [], 0, 24), flat, [0.3], '0.480'],
    // and the kerb over nothing but the slab, and one that stands out over the slab's side, above its top
    ['two overhangs and a median', prism([[0, -0.3], [1.5, -0.3], [1.5, -2], [10.5, -2], [10.5, -0.3], [12, -0.3], [12, 0], [6, 0], [6, 0.2], [5, 0.2], [5, 0], [0.5, 0], [0.5, 0.15], [0, 0.15]], [], 0, 24), flat, [3, 1, 8], '12.000'],
    ['a slab with kerbs', slab([[0, 0.15]]), flat, [6.1, 1], '12.000'], ['kerbs that stand out', slab([[0, 0.05], [-0.1, 0.05], [-0.1, 0.15]]), flat, [6.1, 1], '12.000'],
  ]) {
    const { page, errors } = await open(glb([{ id: 1, name: 'Deck', category: 'Roads', solid }], 'Deck'));
    await measuring(page, 'laser');
    for (const x of xs) assert.match(await laser(page, [x, y(x), 12], 8), new RegExp(`^length 24\\.000 · width ${width.replace('.', '\\.')} · `), `${what}, clicked at ${x}`);
    assert.deepEqual(errors(), []);
    await page.close();
  }
});

test('the laser on an underside ends at the web that hangs from it: an overhang is as wide as it is; what is small is gone past', async () => {
  const level = prism([[2.5, -2], [9.5, -2], [9.5, -0.4], [12, -0.4], [12, 0], [0, 0], [0, -0.4], [2.5, -0.4]], [], 0, 24);
  const webs = prism([[2.5, -2], [3.5, -2], [3.5, -0.3], [8.5, -0.3], [8.5, -2], [9.5, -2], [9.5, -0.3], [12, -0.3], [12, 0], [0, 0], [0, -0.3], [2.5, -0.3]], [], 0, 24);
  // a fascia 0.15 x 0.2 m at its edge, a rib 0.1 x 0.1 m
  const fascia = prism([[2.5, -2], [9.5, -2], [9.5, -0.4], [11.2, -0.4], [11.2, -0.5], [11.3, -0.5], [11.3, -0.4], [11.85, -0.4], [11.85, -0.6], [12, -0.6], [12, 0], [0, 0], [0, -0.4], [2.5, -0.4]], [], 0, 24);
  const slab = (x0, x1, y) => prism([[x0, y], [x1, y], [x1, -0.25], [12, -0.25], [12, 0], [0, 0], [0, -0.25], [x0, -0.25]], [], 0, 24);
  const both = (side, w) => prism([...side, ...side.map(([x, y]) => [w - x, y]).toReversed(), [w, 0], [0, 0]], [], 0, 24);
  const footing = both([[0, -0.6], [1, -0.6], [1, -1], [1.5, -1], [1.5, -1.4]], 8), panel = both([[0, -0.3], [3, -0.3], [3, -0.5], [3.75, -0.5], [3.75, -3]], 8), rib = both([[0, -0.3], [1.3, -0.3], [1.3, -0.45], [1.7, -0.45], [1.7, -0.3], [2.5, -0.3], [2.5, -2.5]], 12);
  // 2.5 % across, so 2.5 m level are 2.501 m along it; its ends upright, met half way down square to it: 5 mm less where it falls to the end, more where it rises
  const fall = prism([[0, -0.4], [2.5, -0.3375], [2.5, -2.5], [9.5, -2.5], [9.5, -0.1625], [12, -0.1], [12, 0.3], [0, 0]], [], 0, 24);
  const frame = (y, w) => prism([[0, y], [w, y], [w, -0.25], [12 - w, -0.25], [12 - w, y], [12, y], [12, 0], [0, 0]], [], 0, 24);
  const post = { id: 2, name: 'Post', category: 'Structural Columns', solid: box(10.2, -3, 11, 10.5, -0.4, 13) };
  for (const [what, solid, clicks, ...others] of [
    ['an overhang', level, [[11, -0.4, '2.500'], [1, -0.4, '2.500'], [9.7, -0.4, '2.500'], [6, -2, '7.000']]],
    // 2.5 m along the slope of 0.1 on them: 2.502, and its end, met half way down square to it, 7 mm further
    ['one that slopes', deck(2), [[11, -0.34, '2.5(09|10)'], [6, -2, '7.000']]],
    ['two webs', webs, [[6, -0.3, '5.000'], [11, -0.3, '2.500'], [3, -2, '1.000']]],
    ['a fascia and a rib', fascia, [[11, -0.4, '2.500'], [11.5, -0.4, '2.500'], [1, -0.4, '2.500']]],
    ['a beam under a slab', slab(5.7, 6.3, -0.8), [[2, -0.25, '5.700']]], ['a drop panel, less deep than the slab', slab(4.8, 7.2, -0.45), [[2, -0.25, '12.000']]],
    ['edge beams', frame(-0.8, 0.3), [[2, -0.25, '12.000']]], ['edge beams that lean out', both([[0, -0.3], [0.3, -0.8], [0.6, -0.8], [0.6, -0.3]], 12), [[4, -0.3, '12.000']]],
    ['edge beams with a duct, and a nose', prism([[0, -0.2], [0.12, -0.2], [0.12, -0.9], [0.6, -0.9], [0.6, -0.3], [11.4, -0.3], [11.4, -0.9], [12, -0.9], [12, 0], [0, 0]], [[[0.25, -0.75], [0.45, -0.75], [0.45, -0.4], [0.25, -0.4]], [[11.6, -0.75], [11.8, -0.75], [11.8, -0.4], [11.6, -0.4]]], 0, 24), [[4, -0.3, '12.000']]],
    ['a hollow slab with a shallow rib', prism([[0, -0.3], [4, -0.3], [4, -0.4], [4.3, -0.4], [4.3, -0.3], [12, -0.3], [12, 0], [0, 0]], Array.from({ length: 19 }, (_, i) => [[0.4 + 0.6 * i, -0.25], [0.8 + 0.6 * i, -0.25], [0.8 + 0.6 * i, -0.07], [0.4 + 0.6 * i, -0.07]]), 0, 24), [[1, -0.3, '12.000'], [6, -0.3, '12.000']]],
    ['walls', frame(-3, 0.3), [[2, -0.25, '11.400']]],
    ['a footing in shallow steps', footing, [[0.5, -0.6, '8.000']]], ['a drop panel round a column', panel, [[1, -0.3, '3.750']]], ['a wide shallow rib before the web', rib, [[0.4, -0.3, '2.500']]],
    ['crossfall', fall, [[1, -0.375, '2.49[5-9]'], [11, -0.125, '2.50[4-8]']]], ['ribs as deep as the slab is thick', slab(4, 4.3, -0.5), [[2, -0.25, '12.000'], [7, -0.25, '12.000']]],
    // the sloping underside of stairs goes on through their foot, as before: 2 m along the slope (4 in 5 across, 3 in 5 up), its ends met half way down: 2.4 m level
    ['stairs', prism([[0, -0.6], [0.8, -0.6], [0.8, 0.4], [2.4, 1.6], [2.4, 2], [2, 2], [0, 0.5]], [], 0, 24), [[1.6, 1, '3.000']]],
    ['another element sooner than the web', level, [[11, -0.4, '1.500']], post],
    ['a web that is a body of its own', bodies(box(0, -0.4, 0, 12, 0, 24), box(2.5, -2, 0, 9.5, -0.4, 24)), [[11, -0.4, '2.500'], [1, -0.4, '2.500'], [6, -2, '7.000']]],
  ]) {
    const { page, errors } = await open(glb([{ id: 1, name: 'Deck', category: 'Roads', solid }, ...others], 'Deck'));
    // turned to be seen from below, and left so
    await page.mouse.move(640, 700);
    await page.mouse.down();
    await page.mouse.move(640, 300, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    await measuring(page, 'laser');
    for (const [x, y, width] of clicks) assert.match(await laser(page, [x, y, 12], null), new RegExp(`^length 24\\.000 · width ${width.replace('.', '\\.')} · `), `${what}, clicked at ${x}`);
    assert.deepEqual(errors(), []);
    await page.close();
  }
});

/** Bodies of one element. */
function bodies(...list) {
  let from = 0;
  const join = (k) => Float32Array.from(list.flatMap((g) => [...g[k]])), indices = Uint32Array.from(list.flatMap((g) => { const at = from; from += g.positions.length / 3; return Array.from(g.indices, (i) => i + at); }));
  return { positions: join('positions'), normals: join('normals'), indices };
}
const across = (...corners) => prism(corners, [], 0, 12), block = (x0, y0, x1, y1) => box(x0, y0, 0, x1, y1, 12);
/** An abutment 12 m long: a footing of 6 x 1.2 m, on it a layer that slopes up to 0.1 m at the wall, and a wall 1 m thick, 2 m from the edge at x = 0. */
const ABUTMENT = [across([0, 0], [6, 0], [6, 1.2], [0, 1.2]), across([0, 1.2], [6, 1.2], [3, 1.3], [2, 1.3]), across([2, 1.3], [3, 1.3], [3, 6.3], [2, 6.3])];
const ABUTMENT_ONE = across([0, 0], [6, 0], [6, 1.2], [3, 1.3], [3, 6.3], [2, 6.3], [2, 1.3], [0, 1.2]);

test('the laser on a footing stops at the wall of its own element, and its thickness goes through the bodies that touch', async () => {
  const t = 0.6, mirror = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 70, 0, 0, 1];
  const el = (name, solid, more) => ({ name, category: 'Structural Foundations', solid, ...more }), turned = (x, y, z) => [30 + x * Math.cos(t) + z * Math.sin(t), y, z * Math.cos(t) - x * Math.sin(t)];
  const { page, errors } = await open(glb([el('Three bodies', bodies(...ABUTMENT), { id: 1 }), el('Turned', placed(bodies(...ABUTMENT), 'y', t, [30, 0, 0]), { id: 2 }), el('Mirrored', bodies(...ABUTMENT), { id: 3, matrix: mirror }), el('One solid', placed(ABUTMENT_ONE, 'y', 0, [90, 0, 0]), { id: 4 })], 'Abutments'));
  await measuring(page, 'laser');
  const is = /^length 12\.000 · width 2\.00[0-3] · thickness 1\.25[0-2] /, all = [['three bodies', [1, 1.25, 6]], ['turned', turned(1, 1.25, 6)], ['one solid', [91, 1.25, 6]]];
  for (const [what, p] of all) assert.match(await laser(page, p, 7), is, what);
  // the mirrored one's other side is seen: 3 m, the layer 0.1 m in 3
  assert.match(await laser(page, [64 + 1.5, 1.25, 6], 7), /^length 12\.000 · width 3\.00[0-3] · thickness 1\.25[0-2] /, 'mirrored');
  assert.match(await laser(page, [2.5, 6.3, 6], 9), /^length 12\.000 · width 1\.000 · thickness 6\.300 /, 'on the wall: down through the footing');
  // exploded: as built
  await page.click('#tb-explode');
  await page.fill('#explode-amount', '60');
  await page.waitForFunction(() => window.viewer.state().explode.amount > 0 && !window.viewer.state().explode.animating);
  await page.click('#tb-explode');
  const by = await page.evaluate(() => { const [min] = window.viewer.drawnBox(0); return min; });   // (it began at 0, 0, 0)
  assert.ok(Math.hypot(...by) > 1, 'moved');
  if (await page.isHidden('#measure')) await measuring(page, 'laser');
  assert.match(await laser(page, [1 + by[0], 1.25 + by[1], 6 + by[2]], 7), is, 'exploded');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('the laser on a top goes past steps, kerbs and parapets at the edge, and stops at what is higher; along a wall at another one', async () => {
  const footing = ABUTMENT[0], deck = block(0, 0, 12, 0.4), sub = (...list) => bodies(footing, ...list);
  /** A deck whose web stands 0.3 m in from its edges, with parapets 0.5 m wide and so high. */
  const parapets = (h) => across([0.3, -2], [11.7, -2], [11.7, -0.4], [12, -0.3], [12, h], [11.5, h], [11.5, 0], [0.5, 0], [0.5, h], [0, h], [0, -0.3], [0.3, -0.4]);
  const shapes = [
    ['into the footing by 1 mm', sub(block(2, 1.199, 3, 6)), [1, 1.2], '2.000'], ['by 1 m', sub(block(2, 0.2, 3, 6)), [1, 1.2], '2.000'],
    ['a plinth before the wall', sub(block(1.9, 1.2, 3.1, 1.3), block(2, 1.3, 3, 6)), [1, 1.2], '2.000'], ['a wall that leans', sub(across([2, 1.2], [3, 1.2], [3.8, 6], [2.8, 6])), [1, 1.2], '2.000'],
    ['a slab over it, not on it', bodies(footing, box(1, 5, 0, 5, 5.4, 1)), [1, 1.2], '6.000'], ['a wall at the far edge', sub(block(5.7, 1.2, 6, 6.2)), [1, 1.2], '5.700'],
    ['kerbs', bodies(deck, block(0, 0.4, 0.5, 0.7), block(11.5, 0.4, 12, 0.7)), [6, 0.4], '12.000'], ['parapets', bodies(deck, block(0, 0.4, 0.3, 1.3), block(11.7, 0.4, 12, 1.3)), [6, 0.4], '12.000'],
    ['parapets over webs', parapets(0.9), [6, 0], '12.000'], ['between two walls', bodies(block(0, 0, 8, 0.5), block(0, 0.5, 0.6, 2.5), block(7.4, 0.5, 8, 4)), [5, 0.5], '6.800'],
  ];
  const { page, errors } = await open(glb([...shapes.map(([name, solid], i) => ({ id: i + 1, name, category: 'Floors', solid: placed(solid, 'y', 0, [25 * i, 0, 0]) })),
    { id: 50, name: 'Wall with a cross wall', category: 'Walls', solid: placed(bodies(box(0, 0, 0, 12, 3, 0.3), box(2, 0, 0.3, 2.3, 3, 3)), 'y', 0, [0, 0, 40]) }], 'Shapes'));
  await measuring(page, 'laser');
  for (const [i, [what, , [x, y], width]] of shapes.entries()) assert.match(await laser(page, [25 * i + x, y, 8], 8), new RegExp(`^length 12\\.000 · width ${width.replace('.', '\\.')} · `), what);
  assert.match(await laser(page, [7, 1.5, 40.3], 7), /^length 9\.700 · height 3\.000 · thickness 0\.300 /, 'a cross wall');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('the laser on a top in two materials, the line between them slanted: the way of the whole top; a small patch of another one too', async () => {
  // 24 x 8 m, 0.3 thick, a mesh for each material as an export has them: that of `other`'s triangles, and the rest of the road
  const mesh = (tris) => ({ positions: Float32Array.from(tris.flat(2)), normals: Float32Array.from(tris.flatMap(() => [0, 1, 0, 0, 1, 0, 0, 1, 0])), indices: Uint32Array.from({ length: 3 * tris.length }, (_, i) => i) });
  const parted = (h, top, other) => {
    const { positions, normals, indices } = road({ h, fan: false, n: 24 }), P = (i) => Array.from(positions.slice(3 * i, 3 * i + 3)), tris = [];
    for (let i = 0; i < indices.length; i += 3) tris.push({ t: [P(i), P(i + 1), P(i + 2)], up: normals[3 * i + 1] > 0.9 });
    const all = [...tris.filter((x) => !x.up || !top).map((x) => x.t), ...(top ?? [])];
    return [[mesh(all.filter((t) => !other(t))), 'Concrete'], [mesh(all.filter(other)), 'Other']];
  };
  const A = [4, 0, -4], B = [8.62, 0, 4], left = [[[0, 0, -4], [0, 0, 4], A], [A, [0, 0, 4], B]], right = [[A, B, [24, 0, -4]], [[24, 0, -4], B, [24, 0, 4]]];
  const strip = (t) => t.every(([x, y]) => x >= 12 && x <= 13 && Math.abs(y - CREST(x)) < 1e-4);
  for (const [what, h, solids, clicks] of [['parted at 30°', () => 0, parted(() => 0, [...left, ...right], (t) => left.includes(t)), [[3, -1], [6, 2], [14, 0]]], ['a strip, rounded', CREST, parted(CREST, null, strip), [[12.5, 0], [9, 1]]]]) {
    const { page, errors } = await open(glb([{ id: 1, name: 'Road', category: 'Roads', solids }], 'Road'));
    await measuring(page, 'laser');
    for (const [x, z] of clicks) assert.equal(await lengths(page, x, z, h(x)), '24.00 × 8.000', `${what}, clicked at ${x}, ${z}`);
    assert.deepEqual(errors(), []);
    await page.close();
  }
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
