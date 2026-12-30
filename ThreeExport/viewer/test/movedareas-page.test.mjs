// Areas on a slab that a newer version of its file has somewhere else, in the page (in Node: movedareas.test.mjs): the shape
// goes along, the rest of the face is clicked, or was before; a piece cut with a line, taken off and clicked again; the m²
// and kg in Quantities, Undo of each step and of Replace, the file moved and turned by hand, Save file opened again; a drawing
// left with Esc, opened again on the slab where it is now.
//   node build.mjs && node --test test/movedareas-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';
import { plan, prism } from './rooms-sample.mjs';

const { up, down, boxes, open, save } = pages('movedareas');
before(up);
after(down);

const TOP = 2;   // m
const free = (page) => page.evaluate(() => document.activeElement?.blur());
const note = (page) => page.textContent('#a-note');
/** The Areas, name -> [m², kg of Paint]. */
const areas = (page) => page.evaluate(() => Object.fromEntries(window.viewer.areas().map((a) => [a.id, [Math.round(a.net * 100) / 100, a.own.Paint ? parseFloat(a.own.Paint) : null]])));
/** A version of the file with the slab at x, this high. */
const version = (name, x, file = name, high = TOP) => boxes(name, [{ id: 1, name: 'slab', category: 'Floors', at: [x, 0, 0], size: [10, high, 10] }], { file });
/** A click on the top of the slab, that is at x0 now, at [x, z] of it. */
async function at(s, x, z) { await s.page.waitForTimeout(420); await s.clickAt([s.x0 + x, s.top ?? TOP, z]); }
async function pick(s, x, z) { await free(s.page); await s.page.keyboard.press('Escape'); await s.page.keyboard.press('Escape'); await at(s, x, z); }
const see = (s) => s.look([s.x0, 0, 0], [s.x0 + 10, TOP, 10]);
async function marking(s) { await free(s.page); await s.card('areas'); if (await s.page.getAttribute('#a-mark', 'aria-pressed') !== 'true') await s.page.click('#a-mark'); }
/** Draw a shape, begun with a click at a point: a square from a corner, as long as typed; finish: false: it is left open. */
async function draw(s, from, corner, size, finish = true) {
  await s.card('areas');
  await s.page.click('#a-draw');
  await at(s, ...from);
  await s.page.click('#z-form [data-tool="rect"]');
  await at(s, ...corner);
  await s.page.mouse.move(...await s.page.evaluate((q) => window.viewer.project(q), [s.x0 + corner[0] + 0.5, TOP, corner[1] + 0.5]));
  await s.page.keyboard.type(size);
  await s.page.keyboard.press('Enter');
  if (finish) await done(s);
}
async function done(s) { await s.page.click('#z-form [data-za="finish"]'); await s.settled(); }
/** The totals in Quantities: [m², kg]. */
async function total(s) {
  const row = (await s.table(['Category'], ['Net area', 'Paint'], 'all')).at(-1).slice(1).map((x) => (typeof x === 'number' ? Math.round(100 * x) / 100 : x));
  await s.page.click('#q-close');
  return row;
}
/** Replace, in Files, with a version that has the slab at x. */
async function replace(s, file, x) {
  await s.card('files');
  await Promise.all([s.page.waitForEvent('filechooser').then((c) => c.setFiles(file)), s.page.locator('#fl-list li').first().locator('[data-a="replace"]').click()]);
  await s.page.waitForFunction(() => /^Replaced/.test(document.querySelector('#fl-note').textContent));
  s.x0 = x;
  await see(s);
}
async function begun(name) {
  const s = await open([version(name, 0)], { viewport: { width: 1500, height: 900 } });
  s.x0 = 0;
  await see(s);
  return s;
}
async function undo(s) { await free(s.page); await s.page.keyboard.press('Control+z'); await s.settled(); }

test('a shape, the slab 2.5 m further along, the rest clicked: 4 and 96 m²; one more shape; Undo of each and of Replace; the same 20 m further along', async () => {
  const s = await begun('Rest'), { page } = s;
  await draw(s, [2, 2], [1, 1], '2x2');
  await pick(s, 2, 2);
  await s.own('Paint', '25', { kind: 'number', unit: 'kg' });
  for (const x of [2.5, 20]) {
    await replace(s, version('Rest', x, `Rest ${x}`), x);
    assert.deepEqual(await areas(page), { A1: [4, 25] });
    await marking(s);
    await at(s, 8, 8);
    assert.match(await note(page), /^Marked A\d, Formwork: 96\.00 m²/);
    const [, two] = Object.keys(await areas(page));
    assert.deepEqual(await areas(page), { A1: [4, 25], [two]: [96, null] });
    assert.deepEqual(await total(s), [100, 25]);
    await draw(s, [6, 6], [6, 6], '1x1');
    assert.match(await note(page), new RegExp(`^Drew A\\d, Formwork: 1\\.00 m²; ${two} keeps 95\\.00 m²`));
    assert.deepEqual(Object.values(await areas(page)), [[4, 25], [95, null], [1, null]]);
    assert.deepEqual(await total(s), [100, 25]);
    await undo(s);
    assert.deepEqual(await areas(page), { A1: [4, 25], [two]: [96, null] });
    await undo(s);
    assert.deepEqual(await areas(page), { A1: [4, 25] });
    await undo(s);   // Replace
    await page.waitForFunction(() => /^Back to/.test(document.querySelector('#fl-note').textContent));
    s.x0 = 0;
    await see(s);
    assert.deepEqual(await areas(page), { A1: [4, 25] });
    await marking(s);
    await at(s, 0.5, 2);   // beside it, where it was drawn: the rest of the face
    assert.match(await note(page), /^Marked A\d, Formwork: 96\.00 m²/);
    await undo(s);
  }
  await s.close();
});

test('a shape and the rest marked before: nothing counts twice after Replace, and nothing changed with the model; moved and turned by hand, one more version, Save file', async () => {
  const s = await begun('Both'), { page } = s;
  await draw(s, [2, 2], [1, 1], '2x2');
  await marking(s);
  await at(s, 6, 6);
  await pick(s, 2, 2);
  await s.own('Paint', '25', { kind: 'number', unit: 'kg' });
  await pick(s, 6, 6);
  await s.type('Paint', '96');
  await replace(s, version('Both', 2.5, 'Both 2'), 2.5);
  assert.deepEqual(await areas(page), { A1: [4, 25], A2: [96, 96] });
  assert.deepEqual(await page.evaluate(() => [window.viewer.areasChanged(), window.viewer.areasLost()]), [[], []]);
  assert.deepEqual(await total(s), [100, 121]);
  // Files: turned by 30° and moved, typed
  await s.card('files');
  await page.locator('#fl-list li').first().locator('[data-a="move"]').click();
  await page.fill('#fl-list .fl-move input[data-rotate]', '30');
  await page.fill('#fl-list .fl-move input[data-axis="0"]', '12');
  await page.click('#fl-list .fl-move [data-a="apply"]');
  await s.settled();
  const placed = async () => (await page.evaluate(() => window.viewer.models())).map((m) => [m.move[0], m.rotate]);
  assert.deepEqual(await placed(), [[12, 30]]);
  assert.deepEqual(await areas(page), { A1: [4, 25], A2: [96, 96] });
  const kept = await page.evaluate(() => window.viewer.areasKept().areas.map(({ p, c, cut }) => ({ p, c, cut })));
  assert.deepEqual([kept[0].cut, kept[0].c.map((v) => Math.round(v * 1000) / 1000)], [kept[1].cut, [7.5, -5, 1]]);
  await replace(s, version('Both', 20, 'Both 3'), 20);
  assert.deepEqual(await placed(), [[12, 30]]);
  assert.deepEqual(await areas(page), { A1: [4, 25], A2: [96, 96] });
  assert.deepEqual(await page.evaluate(() => [window.viewer.areasChanged(), window.viewer.areasLost()]), [[], []]);
  const file = await save(page, 'both.html');
  await s.close();
  const again = await open(null, { url: file, viewport: { width: 1500, height: 900 } });
  again.x0 = 20;
  assert.deepEqual(await areas(again.page), { A1: [4, 25], A2: [96, 96] });
  await see(again);
  await replace(again, version('Both', 1.5, 'Both 4'), 1.5);
  assert.deepEqual(await areas(again.page), { A1: [4, 25], A2: [96, 96] });
  assert.deepEqual(await total(again), [100, 121]);
  await again.close();
});

test('a slab at 30 degrees, in the newer version moved and 4 m longer: the shape keeps its 4 m², the rest has the new m²', async () => {
  const c = Math.cos(Math.PI / 6), at30 = (u, v, dx = 0, dz = 0) => [dx + u * c + v / 2, dz - u / 2 + v * c], slab = (file, dx, dz, long) => boxes('Turned', [{ id: 1, name: 'slab', category: 'Floors', volume: 12 * long, solid: plan([[0, 6], [long, 6], [long, 0], [0, 0]].map(([u, v]) => at30(u, v, dx, dz)), 0, TOP) }], { file });
  const s = await open([slab('Turned', 0, 0, 10)], { viewport: { width: 1500, height: 900 } }), { page } = s;
  s.x0 = 0;
  await s.look([0, 0, -5], [12, TOP, 6]);
  await marking(s);
  await at(s, ...at30(6, 3));
  assert.deepEqual(await areas(page), { A1: [60, null] });
  await pick(s, ...at30(6, 3));
  await page.click('[data-area-act="cut"]');
  await page.click('#z-form [data-tool="rect"]');
  await at(s, ...at30(1, 1));
  await page.mouse.move(...await page.evaluate((q) => window.viewer.project(q), [at30(2, 2)[0], TOP, at30(2, 2)[1]]));
  await page.keyboard.type('2x2');
  await page.keyboard.press('Enter');
  await done(s);
  assert.deepEqual(Object.values(await areas(page)).map((x) => x[0]).sort((a, b) => a - b), [4, 56]);
  await s.card('files');
  await Promise.all([page.waitForEvent('filechooser').then((x) => x.setFiles(slab('Turned 2', 5, 3, 14))), page.locator('#fl-list li').first().locator('[data-a="replace"]').click()]);
  await page.waitForFunction(() => /^Replaced/.test(document.querySelector('#fl-note').textContent));
  assert.deepEqual(Object.values(await areas(page)).map((x) => x[0]).sort((a, b) => a - b), [4, 80]);
  await s.close();
});

test('a slab turned by 20 degrees, then by 110 in all: the shape and the rest are at the same places of it; a drawing left with Esc before both, open again with Ctrl+Z; Save file', async () => {
  const at20 = (deg, dx, dz) => ([u, v]) => { const c = Math.cos((deg * Math.PI) / 180), k = Math.sin((deg * Math.PI) / 180); return [dx + u * c + v * k, dz - u * k + v * c]; };
  const slab = (file, ...to) => boxes('Turns', [{ id: 1, name: 'slab', category: 'Floors', volume: 160, solid: plan([[0, 8], [10, 8], [10, 0], [0, 0]].map(at20(...to)), 0, 2) }], { file });
  const s = await open([slab('Turns', 0, 0, 0)], { viewport: { width: 1500, height: 900 } }), { page } = s, FIRST = { A1: [4, null], A2: [76, null] };
  s.x0 = 0;
  await s.look([0, 0, 0], [10, TOP, 8]);
  await draw(s, [2, 2], [1, 1], '2x2');
  await marking(s);
  await at(s, 8, 6);
  assert.deepEqual(await areas(page), FIRST);
  await draw(s, [6, 6], [6, 6], '1x1', false);
  for (let k = 0; k < 4 && await page.isVisible('#z-form [data-za="finish"]'); k++) await page.keyboard.press('Escape');
  /** The Area a click at a place of the slab picks. */
  const picked = async (x, ...to) => {
    const [a, b] = [[0, 0], [10, 8]].map(at20(...to)), names = [];
    await x.look([Math.min(a[0], b[0]) - 3, 0, Math.min(a[1], b[1]) - 3], [Math.max(a[0], b[0]) + 3, TOP, Math.max(a[1], b[1]) + 3]);
    for (const q of [[1.2, 1.2], [2.8, 2.8], [3.3, 1.5], [6, 5]]) {
      const [u, v] = at20(...to)(q);
      await free(x.page);
      for (let k = 0; k < 3; k++) await x.page.keyboard.press('Escape');
      await x.page.waitForTimeout(420);
      await x.clickAt([u, TOP, v]);
      names.push(await x.page.evaluate(() => window.viewer.areas().filter((y) => y.selected).map((y) => y.id).join()));
    }
    return names;
  };
  for (const [file, ...to] of [['Turns 2', 20, 3, 2], ['Turns 3', 110, -1, 6]]) {
    await s.card('files');
    await Promise.all([page.waitForEvent('filechooser').then((x) => x.setFiles(slab(file, ...to))), page.locator('#fl-list li').first().locator('[data-a="replace"]').click()]);
    await page.waitForFunction(() => /^Replaced/.test(document.querySelector('#fl-note').textContent));
    assert.deepEqual(await areas(page), FIRST, file);
  }
  const names = await picked(s, 110, -1, 6);
  assert.deepEqual(names, ['A1', 'A1', 'A2', 'A2']);
  const again = await open(null, { url: await save(page, 'turned.html'), viewport: { width: 1500, height: 900 } });
  assert.deepEqual(await areas(again.page), FIRST);
  assert.deepEqual(await picked(again, 110, -1, 6), names);
  await again.close();
  for (const n of ['Turns 2', 'Turns']) { await undo(s); await page.waitForFunction((x) => document.querySelector('#fl-note').textContent.startsWith(`Back to “${x}”`), n); await s.settled(); assert.deepEqual(await areas(page), FIRST, n); }
  await undo(s);
  assert.equal(await page.textContent('#z-sketch-n'), '1 shape: 1.00 m². It becomes an area. A2 keeps 75.00 m².');
  await done(s);
  assert.deepEqual(await areas(page), { A1: [4, null], A2: [75, null], A3: [1, null] });
  await s.close();
});

test('turned by 20 degrees and an opening more in one version: the shape and the rest are at their places; a square turned by 90 degrees where it stands: the card says to look at its areas', async () => {
  const about = (deg) => ([u, v]) => { const c = Math.cos((deg * Math.PI) / 180), k = Math.sin((deg * Math.PI) / 180); return [4 + (u - 4) * c + (v - 4) * k, 4 - (u - 4) * k + (v - 4) * c]; };
  /** The slab, 8 m deep, turned about its middle, an opening of 1 m² in it or not. */
  const slab = (file, long, deg, hole) => { const turn = about(deg), flat = ([x, z]) => [x, -z], g = prism([[0, 8], [long, 8], [long, 0], [0, 0]].map((q) => flat(turn(q))), hole ? [[[5, 5], [6, 5], [6, 4], [5, 4]].map((q) => flat(turn(q)))] : [], 0, 2), lay = (l) => l.map((_, i) => (i % 3 === 0 ? l[i] : i % 3 === 1 ? l[i + 1] : -l[i - 1])); return boxes('Both', [{ id: 1, name: 'slab', category: 'Floors', volume: 16 * long - (hole ? 2 : 0), solid: { positions: lay(g.positions), normals: lay(g.normals), indices: g.indices } }], { file }); };
  for (const [name, long, deg, isTold] of [['Slab', 11, 20, false], ['Square', 8, 90, true]]) {
    const s = await open([slab(name, long, 0, false)], { viewport: { width: 1500, height: 900 } }), { page } = s, rest = 8 * long - 4;
    s.x0 = 0;
    await s.look([0, 0, 0], [long, TOP, 8]);
    await draw(s, [2, 2], [1, 1], '2x2');
    await marking(s);
    await at(s, 7, 7);
    assert.deepEqual(await areas(page), { A1: [4, null], A2: [rest, null] });
    await s.card('files');
    await Promise.all([page.waitForEvent('filechooser').then((x) => x.setFiles(slab(`${name} 2`, long, deg, true))), page.locator('#fl-list li').first().locator('[data-a="replace"]').click()]);
    await page.waitForFunction(() => /^Replaced/.test(document.querySelector('#fl-note').textContent));
    assert.deepEqual(await areas(page), { A1: [4, null], A2: [rest - 1, null] }, name);
    assert.match(await page.textContent('#fl-note'), isTold ? /1 area changed with it, 2 areas to look at: see Areas\. Undo$/ : /1 area changed with it: see Areas\. Undo$/);
    await s.card('areas');
    if (isTold) {
      assert.equal(await page.textContent('#a-look'), 'Look at A1, A2: their elements changed in the newer version, and may have been turned as well, or turned another way. They are counted, but may be at the wrong place. Select OK');
      assert.equal(await page.getAttribute('#tb-areas-n', 'title'), '1 area changed with the model, 2 areas to look at');
      await page.click('#a-look button:has-text("Select")');
      assert.deepEqual(await page.evaluate(() => window.viewer.areas().filter((x) => x.selected).map((x) => x.id)), ['A1', 'A2']);
      await page.click('#a-look button:has-text("OK")');
    } else {
      const [u, v] = about(deg)([1.3, 2.8]);
      await free(page);
      for (let k = 0; k < 3; k++) await page.keyboard.press('Escape');
      await s.look([-3, 0, -3], [long + 3, TOP, 11]);
      await page.waitForTimeout(420);
      await s.clickAt([u, TOP, v]);
      assert.deepEqual(await page.evaluate(() => window.viewer.areas().filter((x) => x.selected).map((x) => x.id)), ['A1']);
    }
    assert.ok(await page.isHidden('#a-look'));
    await undo(s);
    await page.waitForFunction(() => document.querySelector('#fl-note').textContent.startsWith('Back to'));
    await s.settled();
    assert.deepEqual(await areas(page), { A1: [4, null], A2: [rest, null] });
    assert.ok(await page.isHidden('#a-look'));
    await s.close();
  }
});

test('a piece cut with a line, taken off, the slab 2.5 m further along, clicked again: 40 and 60 m²; its line moved after that', async () => {
  const s = await begun('Line'), { page } = s;
  await marking(s);
  await at(s, 5, 5);
  await pick(s, 5, 5);
  await page.click('[data-area-act="cut"]');
  await page.click('#z-form [data-tool="line"]');
  await at(s, 4, 0);
  await at(s, 4, 10);
  await page.keyboard.press('Enter');
  await page.click('#z-form [data-za="finish"]');
  await s.settled();
  const sizes = async () => Object.values(await areas(page)).map((x) => x[0]).sort((a, b) => a - b);
  assert.deepEqual(await sizes(), [40, 60]);
  await marking(s);
  await at(s, 2, 5);
  assert.deepEqual(await sizes(), [60]);
  await replace(s, version('Line', 2.5, 'Line 2'), 2.5);
  assert.deepEqual(await sizes(), [60]);
  await marking(s);
  await at(s, 2, 5);
  assert.match(await note(page), /^Marked A\d, Formwork: 40\.00 m²/);
  assert.deepEqual(await sizes(), [40, 60]);
  assert.deepEqual((await total(s))[0], 100);
  await undo(s);
  assert.deepEqual(await sizes(), [60]);
  await s.close();
});

test('a drawing left with Esc before two newer versions, open again with Ctrl+Z once both are taken back: its lines are on the slab, the shape there keeps its 4 m²; the first shape on a face too', async () => {
  const s = await begun('Left'), { page } = s, open_ = () => page.isVisible('#z-form [data-za="finish"]');
  const left = async (...shape) => { await draw(s, ...shape, false); for (let k = 0; k < 4 && await open_(); k++) await page.keyboard.press('Escape'); assert.equal(await open_(), false); };
  const back = async (name) => { await undo(s); await page.waitForFunction((n) => document.querySelector('#fl-note').textContent.startsWith(`Back to “${n}”`), name); await s.settled(); };
  await left([2, 2], [1, 1], '2x2');   // the first one on the face
  await replace(s, version('Left', 20, 'Left 2'), 20);
  await replace(s, version('Left', 40, 'Left 3'), 40);
  await back('Left 2');   // (a version a step)
  await back('Left');
  await undo(s);
  s.x0 = 0;
  assert.equal(await page.textContent('#z-sketch-n'), '1 shape: 4.00 m². It becomes an area.');
  await done(s);
  assert.deepEqual(await areas(page), { A1: [4, null] });
  await replace(s, version('Left', 20, 'Left 2'), 20);
  await left([6, 6], [6, 6], '1x1');   // one more, beside it
  await replace(s, version('Left', 22.5, 'Left 4', 2.4), 22.5);   // thicker too
  await replace(s, version('Left', 30, 'Left 5'), 30);
  await back('Left 4');
  await back('Left 2');
  await undo(s);
  s.x0 = 20;
  assert.equal(await page.textContent('#z-sketch-n'), '1 shape: 1.00 m². It becomes an area.');
  await done(s);
  assert.deepEqual(await areas(page), { A1: [4, null], A2: [1, null] });
  await replace(s, version('Left', 22.5, 'Left 4', 2.4), 22.5);
  s.top = 2.4;
  assert.deepEqual(await areas(page), { A1: [4, null], A2: [1, null] });
  await marking(s);
  await at(s, 8, 3);
  assert.match(await note(page), /^Marked A3, Formwork: 95\.00 m²/);
  await s.close();
});
