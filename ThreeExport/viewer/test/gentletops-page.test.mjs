// Areas on a slightly curved deck, in the page (in Node: gentletops.test.mjs): one click marks all of its top; lines and a shape drawn on it follow it, and the
// pointer finds them where they are seen; the walls on it cut it; Quantities, Undo, Replace, Save file opened again; a file saved when each piece of it was a face.
//   node build.mjs && node --test test/gentletops-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pages } from './boxes-page.mjs';
import { box } from './rooms-sample.mjs';
import { arch, deck, even, sizeIn } from './gentle-sample.mjs';

const { up, down, boxes, open, save, dir } = pages('gentletops');
before(up);
after(down);

// 40 x 10 m, 1.3 m higher in the middle than at its ends; and one that rises less
const HIGH = arch(150), DECK = deck(even(40, 40), even(10, 4), HIGH, { smooth: false }), NEWER = deck(even(40, 40), even(10, 4), arch(200), { smooth: false });
const round2 = (x) => Math.round(100 * x) / 100, note = (page) => page.textContent('#a-note');
const version = (d, file, walls = []) => boxes('Deck', [{ id: 1, name: 'deck', category: 'Floors', solid: d.solid, volume: 300 }, ...walls.map((x, i) => ({ id: 2 + i, name: `wall ${x}`, solid: box(x, d.height(x, 5) - 0.4, -1, x + 0.4, 3.5, 11), volume: 10 }))], { file });
const areas = (page) => page.evaluate(() => Object.fromEntries(window.viewer.areas().map((a) => [a.id, Math.round(a.net * 100) / 100])));
/** A click on the deck's top at [x, z]. */
async function at(s, x, z, h = HIGH) { await s.page.waitForTimeout(420); await s.clickAt([x, h(x, z), z]); }
async function start(file) { const s = await open([file], { viewport: { width: 1500, height: 900 } }); await s.look([0, 0, 0], [40, 2, 10]); await s.card('areas'); return s; }
const undo = (page) => page.keyboard.press('Control+z');
const finish = (s) => s.page.click('#z-form [data-za="finish"]');
async function line(s, a, b) { await s.page.click('#z-form [data-tool="line"]'); await at(s, ...a); await at(s, ...b); await s.page.keyboard.press('Enter'); }
async function replace(s, file) {
  await s.card('files');
  await Promise.all([s.page.waitForEvent('filechooser').then((c) => c.setFiles(file)), s.page.locator('#fl-list li').first().locator('[data-a="replace"]').click()]);
  await s.page.waitForFunction(() => /^Replaced/.test(document.querySelector('#fl-note').textContent));
  await s.settled();
}

test('one click marks all of the deck; a line across it and a shape, drawn where they are seen on it; Undo, Replace, Save file opened again', async () => {
  const s = await start(version(DECK, 'Deck')), { page } = s, whole = round2(sizeIn(DECK));
  // the pointer over it shows all of it, before the click
  await page.mouse.move(...await page.evaluate((q) => window.viewer.project(q), [3, HIGH(3, 2), 2]));
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(dir, 'hover.png') });
  await at(s, 3, 2);
  assert.deepEqual(await areas(page), { A1: whole });
  await page.screenshot({ path: path.join(dir, 'marked.png') });
  await page.keyboard.press('Escape');
  await at(s, 30, 7);
  await page.click('#panel [data-area-act="cut"]');
  await line(s, [16, 0], [16, 10]);
  await page.screenshot({ path: path.join(dir, 'line.png') });
  await finish(s);
  const cut = { A1: round2(sizeIn(DECK, [16, 0, 40, 10])), A2: round2(sizeIn(DECK, [0, 0, 16, 10])) };
  assert.deepEqual(await areas(page), cut);
  await undo(page);
  assert.deepEqual(await areas(page), { A1: whole });
  await page.click('#a-draw');
  await at(s, 20, 5);
  await page.click('#z-form [data-tool="line"]');
  for (const q of [[18, 2.5], [23, 2.5], [23, 7.5], [18, 7.5], [18, 2.5]]) await at(s, ...q);
  await page.screenshot({ path: path.join(dir, 'shape.png') });
  await finish(s);
  const shape = sizeIn(DECK, [18, 2.5, 23, 7.5]), drawn = await areas(page), names = Object.keys(drawn);
  assert.equal(names.length, 2);
  // (corners clicked on the screen: to a pixel, unless they snap to the grid)
  const small = Math.min(...Object.values(drawn)), big = Math.max(...Object.values(drawn));
  assert.ok(Math.abs(small - shape) < 0.5 && Math.abs(small + big - whole) < 0.02, `${small} of ${shape}, ${big}: ${whole}`);
  const saved = await save(page, 'saved.html');
  await replace(s, version(NEWER, 'Deck 2'));
  const newer = await areas(page);
  assert.deepEqual(Object.keys(newer), names);
  assert.ok(Math.abs(Object.values(newer).reduce((t, x) => t + x, 0) - sizeIn(NEWER)) < 0.02);
  await undo(page);
  await s.settled();
  assert.deepEqual(await areas(page), drawn, 'Undo of Replace');
  await s.close();
  const again = await open(null, { url: saved });
  assert.deepEqual(await areas(again.page), drawn, 'opened again');
  await again.close();
});

test('cut by elements: the walls across the deck divide its top', async () => {
  const s = await start(version(DECK, 'Walls', [12, 28])), { page } = s;
  await page.click('#a-by button[data-by="elements"]').catch(() => page.click('#a-by button:last-child'));
  for (const x of [5, 20, 35]) await at(s, x, 5);
  assert.deepEqual(await areas(page), { A1: round2(sizeIn(DECK, [0, 0, 12, 10])), A2: round2(sizeIn(DECK, [12.4, 0, 28, 10])), A3: round2(sizeIn(DECK, [28.4, 0, 40, 10])) });
  await page.screenshot({ path: path.join(dir, 'walls.png') });
  await s.close();
});

test('a file saved when each piece of a deck was a face of its own: opened, one Area has all of it, and the card says so', async () => {
  // a crossfall that changes: the pieces lay on each other
  const h = (x, z) => 1 + ((0.01 * x) / 40) * (z - 5), d = deck(even(40, 40), even(10, 10), h, { smooth: false }), s = await start(version(d, 'Old')), { page } = s, whole = sizeIn(d);
  await at(s, 2.3, 1.4, h);
  assert.deepEqual(await areas(page), { A1: round2(whole) });
  const file = await save(page, 'old.html'), text = fs.readFileSync(file, 'utf8');
  await s.close();
  const kept = JSON.parse(/<script id="pb-areas" type="application\/json">(.*?)<\/script>/s.exec(text)[1]);
  const [a] = kept.areas, old = { ...kept, version: 2, areas: [a, { ...a, id: 'a2', p: [20.3, -5.4, h(20.3, 5.4)] }] };
  const was = path.join(dir, 'was.html');
  fs.writeFileSync(was, text.replace(JSON.stringify(kept), () => JSON.stringify(old)));
  const o = await open(null, { url: was });
  assert.deepEqual(await areas(o.page), { A1: round2(whole) });
  await o.card('areas');
  assert.match(await o.page.textContent('#a-tops'), /^This file was saved before a slightly curved top \(a deck, a road\) was one face\. So these areas changed: A1 [\d.]+ → 400\.01 m², A2 [\d.]+ → 0\.00 m²\./);
  await o.page.screenshot({ path: path.join(dir, 'old.png') });
  await o.page.click('#a-tops button:last-of-type');
  assert.ok(await o.page.isHidden('#a-tops'));
  await o.close();
});
