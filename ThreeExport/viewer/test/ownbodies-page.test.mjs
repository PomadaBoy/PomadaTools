// An Element of several bodies in the page (in Node: ownbodies.test.mjs): Cut by elements takes off what its other bodies cover, the pointer and the card say so, and a
// file saved when they did not says which Areas changed.
//   node build.mjs && node --test test/ownbodies-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pages } from './boxes-page.mjs';
import { box } from './rooms-sample.mjs';
import { inBodies } from './areas-card.mjs';

const { up, down, boxes, open, save, dir } = pages('ownbodies');
before(up);
after(down);

// a footing of 6 x 5 m and a column of 2 x 1.5 m on it: one Element
const PIER = inBodies({ solid: box(0, 0, 0, 6, 1, 5) }, { solid: box(2, 1, 1.75, 4, 4, 3.25) }).solid;
const pier = (file) => boxes('Pier', [{ id: 1, name: 'pier', category: 'Structural Foundations', solid: PIER, volume: 39 }], { file });
const areas = (page) => page.evaluate(() => Object.fromEntries(window.viewer.areas().map((a) => [a.id, Math.round(a.net * 100) / 100])));

test('a footing with its column: the part left is marked; a file from before says what changed', async () => {
  const s = await open([pier('pier')], { viewport: { width: 1500, height: 900 } }), { page } = s;
  await s.look([0, 0, 0], [6, 4, 5]);
  await s.card('areas');
  await page.click('#a-by button[data-by="elements"]');
  await s.clickAt([0.6, 1, 4.4]);
  assert.deepEqual(await areas(page), { A1: 27 });
  assert.match(await page.textContent('#a-note'), /27\.00 m² \(full face 30\.00 m²\)/);
  await page.screenshot({ path: path.join(dir, 'pier.png') });
  const file = await save(page, 'now.html'), text = fs.readFileSync(file, 'utf8');
  await s.close();
  const kept = JSON.parse(/<script id="pb-areas" type="application\/json">(.*?)<\/script>/s.exec(text)[1]), was = path.join(dir, 'was.html');
  assert.equal(kept.version, 4);
  fs.writeFileSync(was, text.replace(JSON.stringify(kept), () => JSON.stringify({ ...kept, version: 3 })));
  const o = await open(null, { url: was });
  assert.deepEqual(await areas(o.page), { A1: 27 });
  await o.card('areas');
  assert.match(await o.page.textContent('#a-own'), /^This file was saved when elements were not cut by their own other parts \(a pier by its footing\)\. So these areas changed: A1 30\.00 → 27\.00 m²\./);
  await o.page.click('#a-own button:last-of-type');
  assert.ok(await o.page.isHidden('#a-own'));
  await o.close();
});
