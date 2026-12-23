// Own parameters in the page: a table of every element out of Quantities and back with values
// for the Parts of a cut element, a CSV Excel wrote plainly, units turned; Undo of a change that
// is not the last; what is typed while the group is drawn again. Opens dist/pb-viewer in
// headless Chromium. More: own.test.mjs; the reading itself: ownimport.test.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { box, roomsGlb } from './rooms-sample.mjs';

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'pb-viewer', 'index.html');
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const MODEL = [
  { id: 1, name: 'Pier', category: 'Structural Columns', solid: box(0, 0, 0, 1, 8, 1), more: { volume_m3: 8 } },
  { id: 2, name: 'Slab', category: 'Floors', solid: box(3, 0, 0, 6, 0.3, 4), more: { volume_m3: 3.6 } }, { id: 3, name: 'Wall', category: 'Walls', solid: box(8, 0, 0, 12, 1, 0.25), more: { volume_m3: 1 } },
];

let browser;
before(async () => { browser = await chromium.launch({ args }); });
after(async () => { await browser?.close(); });

async function open() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', acceptDownloads: true, locale: 'en-GB' });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.setDefaultTimeout(10000);
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(app).href);
  await page.setInputFiles('#start-input', [{ name: 'Bridge.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(roomsGlb({ elements: MODEL, name: 'Bridge' })) }]);
  await page.waitForFunction(() => window.viewer.models().length === 1, null, { timeout: 30000 });
  await page.waitForSelector('#status', { state: 'hidden' });
  return { page, errors: () => errors.filter((e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e)) };
}
const card = async (page, name) => { if (await page.isHidden(`#${name}`)) await page.click(`#tb-${name}`); };
async function pick(page, name) {
  await card(page, 'filter');
  await page.locator('#f-list button', { hasText: name }).first().click();
}
async function addParam(page, name, kind, more = {}) {
  await page.click('#panel .own [data-own-act="add"]');
  await page.fill('#panel .own-add [name="name"]', name);
  await page.selectOption('#panel .own-add [name="kind"]', kind);
  for (const [k, v] of Object.entries(more)) await page.fill(`#panel .own-add [name="${k}"]`, v);
  await page.click('#panel .own-add [type="submit"]');
}
const field = (page, name) => page.locator(`#panel .own tr[data-name="${name}"] .own-in`);
const own = (page) => page.evaluate(() => Object.fromEntries(window.viewer.elements().map((e) => [e.type, e.own])));
const importCsv = async (page, name, buffer) => { await page.setInputFiles('#oi-input', [{ name, mimeType: 'text/csv', buffer: Buffer.from(buffer) }]); await page.waitForSelector('#own-import .oi-sum'); };

test('a cut element: each part\'s row of the table comes back to that part, an element\'s to it', async () => {
  const { page, errors } = await open();
  await card(page, 'zones');
  await page.click('#z-heights');
  await page.fill('#z-from', '0');
  await page.fill('#z-to', '4');
  await page.locator('#z-to').press('Enter');
  await page.waitForFunction(() => window.viewer.parts().length === 2);
  await page.click('#tb-qto');
  await page.check('#q-itemize');
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#q-csv')]);
  const lines = fs.readFileSync(await file.path(), 'utf8').trim().split('\r\n');
  assert.ok(lines[0].includes('Unique ID'), lines[0]);
  const filled = lines.map((l, i) => `${l},${i === 0 ? 'Poured' : /~z\d/.test(l) ? '2026-12-01' : /~,/.test(l) ? '2026-12-15' : l.includes('rooms-Slab') ? '2026-12-20' : ''}`);
  await importCsv(page, 'table.csv', filled.join('\r\n'));
  assert.match(await page.textContent('#own-import .oi-sum'), /^4 rows match elements\./);
  await page.click('#own-import [data-oi="go"]');
  assert.deepEqual((await own(page)).Slab, { Poured: '2026-12-20' });
  assert.deepEqual((await own(page)).Pier, {}, 'nothing on the element itself');
  const parts = await page.evaluate(() => window.viewer.parts().map((p) => p.own?.Poured).sort());
  assert.deepEqual(parts, ['2026-12-01', '2026-12-15']);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('an own number of a cut element is shared by its parts: 500 kg is 200 and 300, 500 in all; a price is whole on each; a part\'s own wins', async () => {
  const { page, errors } = await open();
  await pick(page, 'Pier');
  await addParam(page, 'Rebar', 'number', { unit: 'kg' });
  await field(page, 'Rebar').fill('500');
  await field(page, 'Rebar').press('Enter');
  await addParam(page, 'Price', 'number', { unit: '€' });
  await field(page, 'Price').fill('80');
  await field(page, 'Price').press('Enter');
  await card(page, 'zones');
  await page.click('#z-heights');
  await page.fill('#z-from', '0');
  await page.fill('#z-to', '3.2');
  await page.locator('#z-to').press('Enter');
  await page.waitForFunction(() => window.viewer.parts().length === 2);
  const parts = () => page.evaluate(() => Object.fromEntries(window.viewer.parts().map((p) => [p.zone ?? '', p.own])));
  assert.deepEqual(await parts(), { z1: { Rebar: '200 kg', Price: '80 €' }, '': { Rebar: '300 kg', Price: '80 €' } });
  assert.deepEqual((await own(page)).Pier, { Rebar: '500 kg', Price: '80 €' }, 'the element keeps its own');
  // the details panel: where it comes from; both parts selected: they differ
  await pick(page, '· Zone 1');
  assert.equal(await field(page, 'Rebar').getAttribute('placeholder'), '200 kg (shared)');
  assert.equal(await field(page, 'Price').getAttribute('placeholder'), '80 € · from its element');
  assert.equal(await page.getAttribute('#panel .own tr[data-name="Rebar"] th', 'data-v'), '200 kg');
  await page.locator('#f-list button', { hasText: '(no zone)' }).first().click({ modifiers: ['Control'] });
  assert.equal(await field(page, 'Rebar').getAttribute('placeholder'), 'varies');
  assert.equal(await field(page, 'Price').getAttribute('placeholder'), '80 € · from its element');
  // the filter reads each part's share
  await page.click('#f-add');
  await page.fill('#f-rules .rule .r-name', 'Rebar');
  await page.selectOption('#f-rules .rule .r-op', 'gt');
  await page.fill('#f-rules .rule .r-val', '250');
  await page.locator('#f-search').press('Enter');
  assert.deepEqual(await page.evaluate(() => window.viewer.parts().filter((p) => p.match).map((p) => p.zone ?? '')), ['']);
  await page.click('#f-clear');
  // a value typed on a part is that part's, whole; taken away, its share is back
  await pick(page, '· Zone 1');
  await field(page, 'Rebar').fill('260');
  await field(page, 'Rebar').press('Enter');
  assert.deepEqual([(await parts()).z1.Rebar, (await parts())[''].Rebar], ['260 kg', '300 kg']);
  await page.click('#panel .own tr[data-name="Rebar"] [data-own-act="clear"]');
  assert.equal((await parts()).z1.Rebar, '200 kg');
  // a zone's number is all of the zone's: with one part in it, that part's
  await card(page, 'zones');
  await page.click('#z-list [data-za="values"]');
  await field(page, 'Rebar').fill('90');
  await field(page, 'Rebar').press('Enter');
  assert.equal((await parts()).z1.Rebar, '90 kg');
  await page.click('#panel .own tr[data-name="Rebar"] [data-own-act="clear"]');
  // the table: 500 kg in all, with the parts shown or the element
  await pick(page, '· Zone 1');
  await page.locator('#panel .own tr[data-name="Rebar"] th').hover();
  await page.click('#panel .own tr[data-name="Rebar"] th [data-a="qto"]');
  const total = () => page.evaluate(() => window.viewer.qto().rows.at(-1).cells);
  assert.ok((await total()).includes(500), JSON.stringify(await total()));
  await field(page, 'Rebar').fill('260');
  await field(page, 'Rebar').press('Enter');
  await page.waitForFunction(() => window.viewer.qto().rows.at(-1).cells.includes(560), null, { timeout: 5000 });   // the zone's 260 (its values are open still) and the other part's 300
  await card(page, 'zones');
  await page.click('#z-show [data-show="original"]');
  assert.ok((await total()).includes(560), 'what is typed on a zone counts with the elements shown too');
  // without it: the element's own, 500
  await page.click('#z-list [data-za="values"]');
  await page.click('#panel .own tr[data-name="Rebar"] [data-own-act="clear"]');
  assert.ok((await total()).includes(500), JSON.stringify(await total()));
  assert.deepEqual(errors(), []);
  await page.close();
});

test('a plain CSV of a Serbian Excel, in millimetres: the letters and the lengths come in right, and the preview says how', async () => {
  const { page, errors } = await open();
  await pick(page, 'Pier');
  await addParam(page, 'Cover', 'number', { unit: 'm' });
  const cp = { š: 0x9a, č: 0xe8, ž: 0x9e }, text = 'Unique ID;Cover (mm);Količina;Stanje\r\nrooms-Pier;2457;5;Izvršeno\r\n';
  await importCsv(page, 'plain.csv', Uint8Array.from([...text].map((c) => cp[c] ?? c.charCodeAt(0))));
  assert.match(await page.textContent('#own-import .oi-sum'), /^Read as Windows-1250.* 1 row matches an element/);
  assert.match(await page.textContent('#own-import tbody tr:first-child .oi-why'), /^Number, m · turned from mm$/);
  await page.click('#own-import [data-oi="go"]');
  assert.deepEqual((await own(page)).Pier, { Cover: '2.457 m', Količina: '5', Stanje: 'Izvršeno' });
  assert.deepEqual(errors(), []);
  await page.close();
});

test('an Undo left in the filter\'s note, clicked after a value was typed by hand: that value stays', async () => {
  const { page, errors } = await open();
  await pick(page, 'Pier');
  await addParam(page, 'Status', 'text');
  await card(page, 'filter');
  await page.click('#f-set');
  await page.fill('#fs-in', 'Planned');
  await page.click('#fs-go');
  assert.match(await page.textContent('#fs-note'), /on 3 elements\. Undo$/);
  await field(page, 'Status').fill('Poured');
  await field(page, 'Status').press('Enter');
  await page.locator('#fs-note button', { hasText: 'Undo' }).click();
  const all = await own(page);
  assert.deepEqual([all.Pier, all.Slab, all.Wall], [{ Status: 'Poured' }, {}, {}]);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('what is typed stays when the group is drawn again under it: the next field, a new parameter\'s name; two lines in a field are left alone', async () => {
  const { page, errors } = await open();
  await pick(page, 'Pier');
  await addParam(page, 'Note', 'text');
  await addParam(page, 'Status', 'text');
  // the Note taken as the next field is typed in: the group is drawn again after that
  await field(page, 'Note').fill('first');
  await page.evaluate(() => {
    const at = (n) => document.querySelector(`#panel .own tr[data-name="${n}"] .own-in`);
    at('Status').focus();                       // Note is left: its value is taken, and the group drawn again soon
    at('Status').value = 'pou';                 // typed at once
    at('Status').setSelectionRange(2, 2);
  });
  await page.waitForTimeout(80);
  assert.deepEqual((await own(page)).Pier, { Note: 'first' });
  assert.deepEqual(await field(page, 'Status').evaluate((f) => [f.value, document.activeElement === f, f.selectionStart]), ['pou', true, 2]);
  await field(page, 'Status').press('Enter');
  assert.deepEqual((await own(page)).Pier, { Note: 'first', Status: 'pou' });
  // a text of two lines, from a table: Enter in its field, unchanged, changes nothing
  await importCsv(page, 'two.csv', 'Unique ID,Note\r\nrooms-Pier,"one\ntwo"\r\n');
  await page.click('#own-import [data-oi="go"]');
  await page.click('#oi-close');
  await field(page, 'Note').focus();
  await field(page, 'Note').press('Enter');
  assert.equal((await own(page)).Pier.Note, 'one\ntwo');
  assert.deepEqual(errors(), []);
  await page.close();
});
