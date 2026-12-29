// Round shapes of an IFC that gives no volumes, in the page: the m³, the m² of the faces, an Area on the side of a round
// column, its Parts, its mass and the totals of Zones and Quantities all come from the same shape, and agree with what is
// worked out by hand from the radius; and those of a steel beam with fillets. Opens dist/pb-viewer in headless Chromium. The shapes one by one: ifc.test.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';
import { byHand, ROUND, SECTIONS, sampleRoundIfc } from './ifc-sample.mjs';

const at = pages('round');
before(at.up);
after(at.down);

const within = (got, want, what, share = 0.002) => assert.ok(Math.abs(got / want - 1) <= share, `${what}: ${got}, by hand ${want} (${(100 * (got / want - 1)).toFixed(3)} %)`);
const number = (text) => parseFloat(text);

for (const [schema, unit] of [['IFC4', 'mm'], ['IFC2X3', 'ft']]) {
  test(`a round column: its volume, surface and mass, an area on its side and its top, its parts and the totals (${schema}, ${unit})`, async () => {
    const { page, close } = await at.open([{ name: 'Round.ifc', mimeType: 'application/octet-stream', buffer: Buffer.from(sampleRoundIfc({ schema, unit }), 'latin1') }]);
    await page.waitForFunction(() => window.viewer.models().length === 1, null, { timeout: 30000 });
    await page.waitForSelector('#status', { state: 'hidden' });
    const { volume, surface } = ROUND['Round column'], side = 4 * Math.PI, top = Math.PI / 4, kg = 2500 * volume;
    page.setDefaultTimeout(8000);
    const card = async (name) => { if (await page.isHidden(`#${name}`)) await page.click(`#tb-${name}`); };
    const details = () => page.$$eval('#panel table.key tr', (l) => Object.fromEntries(l.map((x) => [x.querySelector('th').textContent, x.querySelector('.val')?.textContent])));

    // the details
    await card('filter');
    await page.fill('#f-search', 'Round column');
    await page.waitForFunction(() => window.viewer.elements().filter((e) => e.shown).length === 1);
    await page.locator('#f-list button', { hasText: 'Round column' }).first().click();
    await page.click('#zoom');
    const d = await details();
    assert.match(d.Volume, /computed/);
    within(number(d.Volume), volume, 'volume');
    within(number(d.Surface), surface, 'surface');
    within(number(d.Mass), kg, 'mass');
    const box = await page.evaluate(() => { const e = window.viewer.elements().find((x) => x.type === 'Round column'); return e.box; });
    const [mx, , mz] = [0, 1, 2].map((k) => (box[0][k] + box[1][k]) / 2), [low, high] = [box[0][1], box[1][1]];
    within(high - low, 4, 'height');

    // an Area on the side, one on the top
    const click = async (...p) => { await page.waitForTimeout(420); const [x, y] = await page.evaluate((q) => window.viewer.project(q), p); await page.mouse.move(x, y); await page.mouse.click(x, y); };
    await page.keyboard.press('Escape');
    await card('areas');
    if (await page.getAttribute('#a-mark', 'aria-pressed') !== 'true') await page.click('#a-mark');
    await click(mx, (low + high) / 2, mz);
    await page.waitForFunction(() => window.viewer.areas().length === 1);
    await click(mx, high, mz);
    await page.waitForFunction(() => window.viewer.areas().length === 2);
    const [onSide, onTop] = await page.evaluate(() => window.viewer.areas());
    assert.deepEqual([onSide.curved, onSide.openings, onTop.curved, onTop.facing], [true, 0, false, 'Up']);
    within(onSide.net, side, 'the side');
    within(onTop.net, top, 'the top');
    await page.keyboard.press('Escape');

    // a Zone over its lower 1.5 m, another over the rest (it stands at 0): the Parts, the pieces of the Area, the totals
    await card('zones');
    for (const [from, to] of [[-1, 1.5], [1.5, 5]]) {
      await page.click('#z-heights');
      await page.fill('#z-from', String(from));
      await page.fill('#z-to', String(to));
      await page.click('#z-form [type="submit"]');
      await page.evaluate(() => window.viewer.recut());
    }
    const parts = await page.evaluate(() => window.viewer.parts().map((p) => [p.zone, p.volume]));
    assert.equal(parts.length, 2, JSON.stringify(parts));
    parts.forEach(([, v], i) => within(v, volume * [1.5, 2.5][i] / 4, `part ${i + 1}`));
    within(parts.reduce((s, [, v]) => s + v, 0), number(d.Volume), 'the parts together', 2e-4);   // (the details round to a litre)
    const rows = (await page.$$eval('#z-list li .z-tot', (l) => l.map((x) => x.textContent))).map((t) => Object.fromEntries(t.split(' · ').map((x) => [x.split(' ')[0], number(x.split(' ')[1])])));
    assert.equal(rows.length, 2);
    rows.forEach((r, i) => {
      const share = [1.5, 2.5][i] / 4;
      within(r.Volume, volume * share, `zone ${i + 1}, volume`, 0.0025);   // (written to a litre)
      within(r.Mass, kg * share, `zone ${i + 1}, mass`);
      within(r.Surface, side * share + top, `zone ${i + 1}, surface`);
    });
    await page.click('#z-qto');
    const q = await page.evaluate(() => window.viewer.qto()), total = (name) => q.rows.at(-1).cells[q.head.indexOf(name)];
    within(total('Volume (m³)'), volume, 'Quantities, volume');
    within(total('Mass (kg)'), kg, 'Quantities, mass');
    within(total('Surface (m²)'), surface, 'Quantities, surface');
    await close();
  });
}

test('a steel beam: its volume, surface and mass, its parts in two zones and the totals, with its fillets', async () => {
  const { page, close } = await at.open([{ name: 'Steel.ifc', mimeType: 'application/octet-stream', buffer: Buffer.from(sampleRoundIfc({ sections: true }), 'latin1') }]);
  await page.waitForFunction(() => window.viewer.models().length === 1, null, { timeout: 30000 });
  await page.waitForSelector('#status', { state: 'hidden' });
  page.setDefaultTimeout(8000);
  const [area, round] = byHand(SECTIONS['HEB 300'].corners), volume = 6 * area, surface = 6 * round + 2 * area, kg = 7850 * volume;   // (it stands, 6 m high)
  const card = async (name) => { if (await page.isHidden(`#${name}`)) await page.click(`#tb-${name}`); };
  await card('filter');
  await page.fill('#f-search', 'HEB 300');
  await page.waitForFunction(() => window.viewer.elements().filter((e) => e.shown).length === 1);
  await page.locator('#f-list button', { hasText: 'HEB 300' }).first().click();
  const d = await page.$$eval('#panel table.key tr', (l) => Object.fromEntries(l.map((x) => [x.querySelector('th').textContent, x.querySelector('.val')?.textContent])));
  assert.match(d.Volume, /computed/);
  within(number(d.Volume), volume, 'volume', 0.006);   // (written to a litre)
  within(number(d.Surface), surface, 'surface');
  within(number(d.Mass), kg, 'mass');
  await card('zones');
  for (const [from, to] of [[-1, 2], [2, 7]]) {
    await page.click('#z-heights');
    await page.fill('#z-from', String(from));
    await page.fill('#z-to', String(to));
    await page.click('#z-form [type="submit"]');
    await page.evaluate(() => window.viewer.recut());
  }
  const parts = await page.evaluate(() => { const on = window.viewer.elements().find((e) => e.type === 'HEB 300').key; return window.viewer.parts().filter((p) => p.key.startsWith(on)).map((p) => p.volume); });
  assert.equal(parts.length, 2, JSON.stringify(parts));
  parts.forEach((v, i) => within(v, volume * [2, 4][i] / 6, `part ${i + 1}`));
  await page.click('#z-qto');
  const q = await page.evaluate(() => window.viewer.qto()), total = (name) => q.rows.at(-1).cells[q.head.indexOf(name)];
  within(total('Volume (m³)'), volume, 'Quantities, volume');
  within(total('Mass (kg)'), kg, 'Quantities, mass');
  within(total('Surface (m²)'), surface, 'Quantities, surface');
  await close();
});
