// Phones upright: the panels open tall and are stretched with a finger: a card by the grip on its lower edge, Quantities
// and the details up over the tools and the title. And a larger phone held sideways, with Hide, Isolate and Cut in the
// details. The page in a phone's browser with touch; what else phones do: phones-page.test.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open, save } = pages('stretch');
before(up);
after(down);

const PHONE = { width: 411, height: 705 }, GAP = 14;   // a phone of 411 x 891 under its browser's bars
const SLAB = { id: 1, name: 'slab', category: 'Floors', at: [0, 0, 0], size: [12, 1, 12] };
const HOUSE = [SLAB, ...Array.from({ length: 30 }, (_, i) => ({ id: 10 + i, name: `column ${i + 1}`, category: 'Columns', at: [1 + (i % 5) * 2, 1, 1 + Math.floor(i / 5) * 1.8], size: [0.5, 3, 0.5], params: Object.fromEntries(Array.from({ length: 12 }, (_, k) => [`P${k}`, `${i}`])) }))];
const CARDS = ['files', 'explode', 'filter', 'colour', 'cuts', 'measure', 'zones', 'areas', 'clashes', 'views'];

const phone = (els = HOUSE, viewport = PHONE, name = 'House') => open([boxes(name, els)], { viewport, mobile: true });
const box = (page, what) => page.locator(what).boundingBox();
const tall = async (page, what) => Math.round((await box(page, what)).height);
/** A finger put down in the middle of what (or at a point), moved by each of dys in turn, and lifted. */
async function drag(page, what, ...dys) {
  const b = Array.isArray(what) ? null : await box(page, what), [x, y0] = b ? [b.x + b.width / 2, b.y + b.height / 2] : what;
  const cdp = await page.context().newCDPSession(page), send = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y == null ? [] : [{ x, y }] });
  let y = y0;
  await send('touchStart', y);
  for (const dy of dys) for (let i = 1, from = y; i <= 8; i++) { y = from + (dy * i) / 8; await page.waitForTimeout(16); await send('touchMove', y); }
  await page.waitForTimeout(60);
  await send('touchEnd');
  await cdp.detach();
  await page.waitForTimeout(260);
}
/** Whether a finger gets at the middle of what. */
const inReach = (page, what) => page.locator(what).evaluate((el) => { const r = el.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && el.contains(e); });
const pick = (page, name) => page.evaluate((n) => [...document.querySelectorAll('#f-list button')].find((b) => b.textContent.includes(n)).click(), name);
const HEAD = '#panel .chip';

/** Each card opened: as tall as what is in it, up to 70 % of the room under the tools, the model in sight under it. */
async function opensTall(page, height) {
  for (const card of CARDS) {
    await page.tap(`#tb-${card}`);
    await page.waitForTimeout(80);
    const c = await box(page, `#${card}`), t = await box(page, '#tools'), room = height - GAP - (t.y + t.height + 10), most = Math.max(Math.min(room * 0.7, room - 130), Math.min(200, room));
    const more = await page.$eval(`#${card}`, (el) => { const b = el.querySelector('.f-body') ?? el; return b.scrollHeight - b.clientHeight; });
    const at = `${card}: ${c.height} of ${room}, ${more} more in it`;
    assert.ok(c.height <= most + 1, at);
    assert.ok(more <= 1 || c.height >= most - 1, at);
    assert.ok(height - (c.y + c.height) >= Math.min(130, room - 200), `the model under ${at}`);
    if (card !== 'explode') assert.ok(await inReach(page, `#${card} header > button:last-child`), card);
    await page.tap(`#tb-${card}`);
  }
}
for (const size of [PHONE, { width: 375, height: 667 }, { width: 360, height: 640 }]) {
  test(`${size.width} x ${size.height}: every card opens as tall as what is in it, up to 70 % of the room; with a filter, a colour, Isolate and a cut on too; the title and its buttons on one line`, async () => {
    const s = await phone(HOUSE, size), { page } = s;
    const line = await page.$$eval('#head-toggle, #head h1, #tb-qto, #tb-save, #tb-download, #settings-toggle, #fit', (l) => l.map((e) => { const r = e.getBoundingClientRect(); return [r.top + r.height / 2, r.left, r.right]; }));
    assert.ok(Math.max(...line.map((r) => r[0])) - Math.min(...line.map((r) => r[0])) < 4, JSON.stringify(line));
    assert.ok(line.every((r) => r[1] >= 0 && r[2] <= size.width));
    assert.ok(line[1][2] - line[1][1] >= 90, `room for the title: ${line[1][2] - line[1][1]}`);
    assert.equal(await page.getByRole('button', { name: 'Fit model', exact: true }).count(), 1);
    await opensTall(page, size.height);
    await page.tap('#tb-filter');
    await page.fill('#f-search', 'column');
    await page.waitForTimeout(200);
    await pick(page, 'column 7');
    await page.tap('#tb-colour');
    await page.tap('#c-quick [data-field="Type"]');
    await page.tap('#tb-colour');
    await page.locator('#panel .pk-main[data-act="isolate"]').tap();
    await page.locator('#panel .pk-main[data-act="cut"]').tap();
    if (await page.isVisible('#cuts')) await page.tap('#tb-cuts');
    await page.tap('#close');
    await opensTall(page, size.height);
    await s.close();
  });
}

test('a card stretched: down to the bottom of the page, up to little more than its title, × in sight; the height stays for the other cards; its list scrolls to the last row at every height', async () => {
  const s = await phone(), { page } = s, bottom = PHONE.height - GAP;
  await page.tap('#tb-filter');
  await page.waitForTimeout(80);
  const opened = await tall(page, '#filter');
  const last = async () => {
    await page.$eval('#filter .f-body', (b) => { b.scrollTop = b.scrollHeight; });
    const [c, r] = [await box(page, '#filter'), await page.locator('#f-list li').last().boundingBox()];
    assert.ok(r.y + r.height <= c.y + c.height, JSON.stringify([c, r]));
    await page.$eval('#filter .f-body', (b) => { b.scrollTop = 0; });
  };
  await drag(page, '#side-grip', 60);
  assert.ok(Math.abs(await tall(page, '#filter') - opened - 60) <= 2, 'it follows the finger');
  await last();
  await drag(page, '#side-grip', 400);
  let c = await box(page, '#filter');
  assert.ok(Math.abs(c.y + c.height - bottom) <= 1, JSON.stringify(c));
  assert.ok(await inReach(page, '#f-close') && await inReach(page, '#side-grip'));
  await last();
  await page.tap('#tb-colour');
  await page.tap('#c-quick [data-field="Type"]');
  await page.waitForTimeout(80);
  c = await box(page, '#colour');
  assert.ok(Math.abs(c.y + c.height - bottom) <= 1, 'as tall for the next card');
  await drag(page, '#side-grip', -600);
  assert.ok(await tall(page, '#colour') <= 100, 'little more than the title');
  assert.ok(await inReach(page, '#colour header > button:last-child') && await inReach(page, '#side-grip'));
  // a swipe in the card scrolls it, and leaves it as tall as it is
  await drag(page, '#side-grip', 200);
  const h = await tall(page, '#colour'), b = await box(page, '#colour .f-body');
  await drag(page, [b.x + 12, b.y + b.height - 30], -90);
  assert.equal(await tall(page, '#colour'), h);
  assert.ok(await page.$eval('#colour .f-body', (x) => x.scrollTop) > 0);
  // a short card is no taller than what is in it
  await page.tap('#colour h2');   // (a list still scrolling from the swipe: the first tap only stops it)
  await page.tap('#tb-explode');
  await drag(page, '#side-grip', 200);
  assert.ok(await tall(page, '#explode') < 130);
  await s.close();
});

test('the details stretched: up over the tools and the title; the first drag down makes them smaller, from the height they open with it closes them', async () => {
  const s = await phone(), { page } = s;
  await page.tap('#tb-filter');
  await pick(page, 'column 7');
  await page.tap('#tb-filter');
  await page.waitForTimeout(80);
  const opened = await tall(page, '#panel');
  await drag(page, HEAD, -100);
  assert.ok(Math.abs(await tall(page, '#panel') - opened - 100) <= 2, 'it follows the finger');
  await drag(page, HEAD, -600);
  let p = await box(page, '#panel');
  assert.deepEqual([Math.round(p.y), Math.round(p.y + p.height)], [GAP, PHONE.height - GAP]);
  assert.ok(await inReach(page, '#close'), '× over the title');
  // a swipe in them scrolls
  await drag(page, [200, 600], -200);
  assert.equal(await tall(page, '#panel'), Math.round(p.height));
  assert.ok(await page.$eval('#panel .p-body', (x) => x.scrollTop) > 0);
  await drag(page, HEAD, 600);
  assert.equal(await tall(page, '#panel'), opened, 'smaller, and still there');
  // up a little and down again in one go: they stay
  await drag(page, HEAD, -120, 120);
  assert.equal(await tall(page, '#panel'), opened);
  await drag(page, HEAD, 150);
  assert.ok(await page.isHidden('#panel'), 'closed');
  // opened again as at first; stretched, × and Back close them
  for (const close of [(q) => q.tap('#close'), (q) => q.goBack()]) {
    await pick(page, 'column 9');
    assert.equal(await tall(page, '#panel'), opened);
    await drag(page, HEAD, -600);
    await close(page);
    await page.waitForTimeout(80);
    assert.ok(await page.isHidden('#panel'));
  }
  await s.close();
});

test('Quantities: opens at 60 % of the page, stretched to the top of it by its grip or its header, made small again, × in sight; its last row is scrolled to', async () => {
  const s = await phone(), { page } = s;
  await page.tap('#tb-qto');
  await page.waitForTimeout(80);
  assert.equal(await tall(page, '#qto'), Math.round(PHONE.height * 0.6));
  await drag(page, '#q-grip', -600);
  let q = await box(page, '#qto');
  assert.deepEqual([Math.round(q.y), Math.round(q.y + q.height)], [GAP, PHONE.height - GAP]);
  assert.ok(await inReach(page, '#q-close') && await inReach(page, '#q-grip'));
  await drag(page, '#qto h2', 300);
  assert.equal(await tall(page, '#qto'), Math.round(q.height) - 300);
  await drag(page, '#q-grip', 600);
  assert.equal(await tall(page, '#qto'), 150);
  assert.ok(await inReach(page, '#q-close'));
  await page.$eval('.q-wrap', (w) => { w.scrollTop = w.scrollHeight; });
  const [r, f] = [await page.locator('#q-table tbody tr').last().boundingBox(), await page.locator('#q-table tfoot tr').boundingBox()];
  assert.ok(r.y + r.height <= f.y + 2, JSON.stringify([r, f]));
  await s.close();
});

test('a card, or Quantities, and the details at once: the card\'s grip shares the room, both × in reach; the details go over everything and back; closed, all is as it opens', async () => {
  const s = await phone(), { page } = s;
  await page.tap('#tb-filter');
  await page.waitForTimeout(80);
  const alone = await tall(page, '#filter');
  await pick(page, 'column 7');
  await page.waitForTimeout(80);
  const [c0, p0] = [await tall(page, '#filter'), await tall(page, '#panel')];
  assert.ok(c0 >= 195 && p0 >= 195, `${c0} and ${p0}`);
  await drag(page, '#side-grip', 60);
  assert.deepEqual([await tall(page, '#filter') - c0, p0 - await tall(page, '#panel')], [60, 60]);
  await drag(page, '#side-grip', 600);
  assert.ok(await tall(page, '#panel') <= 76 && await inReach(page, '#close') && await inReach(page, '#f-close'), 'the details: their title and ×');
  await drag(page, '#side-grip', -600);
  assert.ok(await tall(page, '#filter') <= 100 && await inReach(page, '#close') && await inReach(page, '#f-close'), 'the card: its title and ×');
  await drag(page, HEAD, -600);
  assert.equal(Math.round((await box(page, '#panel')).y), GAP);
  await drag(page, HEAD, 600);
  assert.ok(await inReach(page, '#f-close') && await inReach(page, '#close'));
  await page.tap('#close');
  await page.waitForTimeout(80);
  assert.equal(await tall(page, '#filter'), alone);
  await pick(page, 'column 8');
  await page.waitForTimeout(80);
  assert.deepEqual([await tall(page, '#filter'), await tall(page, '#panel')], [c0, p0]);
  // Quantities above them
  await page.tap('#tb-qto');
  await page.waitForTimeout(80);
  const q0 = await tall(page, '#qto');
  await drag(page, '#q-grip', -600);
  const q = await box(page, '#qto'), p = await box(page, '#panel');
  assert.ok(Math.round(q.y) === GAP && q.y + q.height <= p.y && await inReach(page, '#q-close') && await inReach(page, '#close'));
  await page.tap('#close');
  await page.waitForTimeout(80);
  assert.equal(await tall(page, '#qto'), Math.round(PHONE.height * 0.6), 'that was beside the details');
  assert.ok(q0 >= 150);
  await s.close();
});

test('with a card as it opens the model is tapped under it: an Area, Measure; Fit model and Zoom to put things there', async () => {
  const s = await phone([SLAB]), { page } = s;
  /** The slab's box on the screen, by its corners. */
  const seen = () => page.evaluate(() => { const l = [0, 12].flatMap((x) => [0, 1].flatMap((y) => [0, 12].map((z) => window.viewer.project([x, y, z]))));
    return { top: Math.min(...l.map((p) => p[1])), bottom: Math.max(...l.map((p) => p[1])), left: Math.min(...l.map((p) => p[0])), right: Math.max(...l.map((p) => p[0])) }; });
  for (const [card, done] of [['areas', () => page.evaluate(() => window.viewer.areas().length)], ['measure', () => page.locator('#m-list li').count()]]) {
    await page.tap(`#tb-${card}`);
    await page.tap('#fit');
    await page.waitForTimeout(700);
    const b = await seen(), c = await box(page, `#${card}`);
    assert.ok(b.top >= c.y + c.height && b.bottom <= PHONE.height && b.left >= 0 && b.right <= PHONE.width, `${card}: ${JSON.stringify([b, c])}`);
    const at = await page.evaluate(() => window.viewer.project([6, 1, 6]));
    await page.touchscreen.tap(...at);
    await page.waitForTimeout(700);
    if (card === 'measure') { await page.touchscreen.tap(at[0] + 40, at[1]); await page.waitForTimeout(700); }
    assert.equal(await done(), 1, card);
    if (await page.isVisible('#close')) await page.tap('#close');
    if (await page.isVisible(`#${card}`)) await page.tap(`#tb-${card}`);
  }
  // a line for zones: two points on the slab, under the card with the form
  await page.tap('#tb-zones');
  await page.tap('#z-split');
  await page.tap('#fit');
  await page.waitForTimeout(700);
  for (const p of [[2, 1, 6], [10, 1, 6]]) {
    const q = await page.evaluate((x) => window.viewer.project(x), p), z = await box(page, '#zones');
    assert.ok(q[1] > z.y + z.height, JSON.stringify([q, z]));
    await page.touchscreen.tap(...q);
    await page.waitForTimeout(700);
  }
  await page.fill('#z-at', '4');
  await page.locator('#z-form [type="submit"]').scrollIntoViewIfNeeded();
  await page.tap('#z-form [type="submit"]');
  await page.waitForTimeout(100);
  assert.equal(await page.locator('#z-list li').count(), 2);
  if (await page.isVisible('#close')) await page.tap('#close');
  if (await page.isVisible('#zones')) await page.tap('#tb-zones');
  // turned after Fit model, the slab stays where it is, under the tools
  await page.tap('#fit');
  await page.waitForTimeout(700);
  const mid = () => page.evaluate(() => window.viewer.project([6, 0.5, 6])), m0 = await mid();
  await page.mouse.move(200, 640);
  await page.mouse.down();
  await page.mouse.move(330, 600, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  const near = (a, b, d, what) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < d, `${what}: ${JSON.stringify([a, b])}`);
  const m1 = await mid();
  near(m1, m0, 3, 'turned');
  assert.ok((await seen()).bottom <= PHONE.height);
  // zoomed too, beside a tall card; and panned, then turned: about where it is then
  await page.tap('#tb-filter');
  await page.tap('#fit');
  await page.waitForTimeout(700);
  const f0 = await mid(), w0 = await seen();
  await page.mouse.move(200, 640);
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(60); }
  await page.waitForTimeout(500);
  const f1 = await mid(), w1 = await seen();
  near(f1, f0, 4, 'zoomed');
  assert.ok(w1.right - w1.left > 1.1 * (w0.right - w0.left), 'nearer');
  const swipe = async (button, dx, dy) => { await page.mouse.move(200, 640); await page.mouse.down({ button }); await page.mouse.move(200 + dx, 640 + dy, { steps: 6 }); await page.mouse.up({ button }); await page.waitForTimeout(600); };
  await swipe('right', 30, 0);
  const f2 = await mid();
  assert.ok(f2[0] - f1[0] > 15, 'panned');
  await swipe('left', 40, 0);
  near(await mid(), f2, 25, 'turned after a pan');
  await page.tap('#tb-filter');
  await page.tap('#tb-filter');
  await pick(page, 'slab');
  await page.tap('#tb-filter');
  await page.tap('#zoom');
  await page.waitForTimeout(700);
  const b = await seen(), p = await box(page, '#panel'), t = await box(page, '#tools');
  assert.ok(b.top >= t.y + t.height && b.bottom <= p.y, JSON.stringify([b, p]));
  await s.close();
});

test('the page made low by a keyboard: what is typed in stays in sight, in a card and in the details', async () => {
  const s = await phone(), { page } = s, low = { width: PHONE.width, height: 400 };
  const visible = async (what) => {
    await page.setViewportSize(low);
    await page.waitForTimeout(250);
    assert.ok(await inReach(page, what), `${what}: ${JSON.stringify(await box(page, what))}`);
    await page.setViewportSize(PHONE);
    await page.waitForTimeout(150);
  };
  await page.tap('#tb-filter');
  await page.tap('#f-search');
  await visible('#f-search');
  await page.tap('#f-add');
  await page.locator('#f-rules .r-val').tap();
  await visible('#f-rules .r-val');
  await pick(page, 'column 7');
  await page.tap('#tb-filter');
  await page.tap('#panel [data-own-act="add"]');
  await page.locator('#panel .own-add [name="name"]').tap();
  await visible('#panel .own-add [name="name"]');
  await s.close();
});

test('stretched, then turned and back, saved and opened again: every panel is in reach', async () => {
  const s = await phone(), { page } = s, turned = { width: 852, height: 231 };
  await page.tap('#tb-qto');
  await drag(page, '#q-grip', -600);
  for (const size of [turned, PHONE]) { await page.setViewportSize(size); await page.waitForTimeout(200); assert.ok(await inReach(page, '#q-close'), `${size.width}`); }
  await page.tap('#q-close');
  await page.tap('#tb-filter');
  await drag(page, '#side-grip', 600);
  await pick(page, 'column 7');
  await drag(page, HEAD, -600);
  for (const size of [turned, PHONE]) { await page.setViewportSize(size); await page.waitForTimeout(200); assert.ok(await inReach(page, '#close'), `${size.width}`); }
  await drag(page, HEAD, 600);
  const file = await save(page, 'stretched.html');
  await s.close();
  const t = await open(null, { url: file, viewport: PHONE, mobile: true });
  for (const x of ['#close', '#settings-toggle', '#tb-filter']) assert.ok(await inReach(t.page, x), x);
  await t.page.tap('#tb-qto');
  await t.page.waitForTimeout(80);
  assert.ok(await inReach(t.page, '#q-close') && await inReach(t.page, '#close'));
  await t.close();
});

for (const size of [{ width: 852, height: 231 }, { width: 891, height: 411 }]) {
  test(`a larger phone sideways, ${size.width} x ${size.height}: Hide, Isolate and Cut in the details with their menus, in sight at once, and no bubble; Properties folded away before too`, async () => {
    const s = await phone(HOUSE, size), { page } = s;
    await page.evaluate(() => localStorage.setItem('rte-props', 'off'));
    await page.evaluate(() => document.body.classList.add('props-off'));
    await page.tap('#tb-filter');
    await page.evaluate(() => window.viewer.fitBox([5, 0, 5], [7, 2, 7]));   // the house fills the view
    await page.waitForTimeout(100);
    await page.touchscreen.tap(size.width * 0.75, size.height * 0.6);
    await page.waitForTimeout(600);
    assert.ok(await page.isVisible('#panel') && await page.isVisible('#filter'));
    assert.ok(await page.isHidden('#pick'), 'no bubble');
    for (const act of ['hide', 'isolate', 'cut']) {
      assert.ok(await inReach(page, `#panel .pk-main[data-act="${act}"]`), act);
      await page.tap(`#panel .pk-more[data-act="${act}"]`);
      const n = await page.locator('#pk-menu button').count();
      assert.ok(n >= 2);
      for (let i = 0; i < n; i++) { await page.locator('#pk-menu button').nth(i).scrollIntoViewIfNeeded(); assert.ok(await inReach(page, `#pk-menu button >> nth=${i}`), `${act} ${i}`); }
      await page.keyboard.press('Escape');
    }
    if (await page.isHidden('#panel')) await pick(page, 'column 7');
    await page.tap('#panel .pk-main[data-act="hide"]');
    assert.equal((await page.evaluate(() => window.viewer.state())).hidden, 1);
    await s.close();
  });
}

test('100 clashes: the list scrolls to its last row with the card as it opens and all the way down; the one tapped is shown under the card; its note stays over a keyboard', async () => {
  const bars = (n, name, category, box) => Array.from({ length: n }, (_, i) => ({ id: name === 'beam' ? 100 + i : 200 + i, name: `${name} ${i}`, category, ...box(i) }));
  const s = await phone([...bars(10, 'beam', 'Structural Framing', (i) => ({ at: [0, 0, i * 1.2], size: [12, 1, 0.5] })), ...bars(10, 'pipe', 'Pipes', (i) => ({ at: [i * 1.2, 0.2, 0], size: [0.3, 0.3, 11.5] }))]), { page } = s;
  await page.tap('#tb-clashes');
  await page.locator('#cl-go').scrollIntoViewIfNeeded();
  await page.tap('#cl-go');
  await page.waitForSelector('#cl-list .cl-go');
  assert.equal((await page.evaluate(() => window.viewer.clashes())).checks[0].items.length, 100);
  for (const stretch of [0, 500]) {
    if (stretch) await drag(page, '#side-grip', stretch);
    const last = page.locator('#cl-list .cl-go').last();
    await last.scrollIntoViewIfNeeded();
    const r = await last.boundingBox(), c = await box(page, '#clashes');
    assert.ok(r.y >= c.y && r.y + r.height <= c.y + c.height, JSON.stringify([r, c]));
    if (stretch) await drag(page, '#side-grip', -200);
  }
  await page.locator('#cl-list .cl-go').last().tap();
  await page.waitForTimeout(700);
  const at = await page.evaluate(() => { const c = window.viewer.clashes(); return window.viewer.project(c.checks[0].items.find((x) => x.a === c.looked.a && x.b === c.looked.b).at); }), c = await box(page, '#clashes');
  assert.ok(at[1] > c.y + c.height && at[1] < PHONE.height, JSON.stringify([at, c]));
  await page.locator('.cl-more [data-note]').tap();
  await page.setViewportSize({ width: PHONE.width, height: 400 });
  await page.waitForTimeout(250);
  assert.ok(await inReach(page, '.cl-more [data-note]'));
  await s.close();
});

test('Cuts, a list of its own: made low and tall again, alone and beside the details', async () => {
  const s = await phone(), { page } = s;
  await page.tap('#tb-filter');
  for (const n of [7, 8, 9, 12, 13]) { await pick(page, `column ${n}`); await page.evaluate(() => document.querySelector('#panel .pk-main[data-act="cut"]').click()); }
  if (await page.isVisible('#close')) await page.tap('#close');
  if (await page.isHidden('#cuts')) await page.tap('#tb-cuts');
  await page.waitForTimeout(100);
  assert.ok(await page.locator('#cut-list li').count() >= 3);
  const h0 = await tall(page, '#cuts');
  await drag(page, '#side-grip', -500);
  assert.ok(await tall(page, '#cuts') <= 100);
  await drag(page, '#side-grip', 500);
  assert.ok(await tall(page, '#cuts') >= h0, `${await tall(page, '#cuts')} of ${h0}`);
  assert.ok(await page.$eval('#cut-list', (l) => l.scrollHeight - l.clientHeight) <= 1);
  await page.tap('#tb-filter');
  await pick(page, 'column 7');
  await page.tap('#tb-cuts');
  await page.waitForTimeout(80);
  await drag(page, '#side-grip', -200);
  const low = await tall(page, '#cuts');
  await drag(page, '#side-grip', 60);
  assert.ok(await tall(page, '#cuts') > low + 40);
  await s.close();
});

test('a panel opened from the details stretched all the way is seen: they get as low as they open; Quantities, stretched sideways before, opens at 60 %', async () => {
  const s = await phone(), { page } = s;
  await page.setViewportSize({ width: 852, height: 411 });
  await page.waitForTimeout(150);
  await page.tap('#tb-qto');
  await page.focus('#q-grip');
  await page.keyboard.press('ArrowDown');
  await page.tap('#q-close');
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(150);
  await page.tap('#tb-qto');
  assert.equal(await tall(page, '#qto'), Math.round(PHONE.height * 0.6));
  await page.tap('#q-close');
  for (const [open, close] of [['#tb-qto', '#q-close'], ['#tb-colour', '#c-close']]) {
    await page.evaluate(() => window.viewer.select?.(null));
    if (await page.isHidden('#panel')) await pick(page, 'column 7');
    await drag(page, HEAD, -600);
    assert.equal(Math.round((await box(page, '#panel')).y), GAP);
    await page.$eval(open, (b) => b.click());   // (as a parameter's own buttons do)
    await page.waitForTimeout(80);
    assert.ok(await inReach(page, close) && await inReach(page, '#close'), open);
    await page.tap(close);
  }
  // however low the page is, both × are in sight
  for (const height of [480, 420, 380]) {
    await page.setViewportSize({ width: PHONE.width, height });
    if (await page.isHidden('#qto')) await page.$eval('#tb-qto', (b) => b.click());
    await page.waitForTimeout(150);
    assert.ok(await inReach(page, '#q-close') && await inReach(page, '#close'), `${height}`);
  }
  await s.close();
});

test('852 x 231 with Quantities open: the details beside it have Hide, Isolate and Cut', async () => {
  const s = await phone(HOUSE, { width: 852, height: 231 }), { page } = s;
  await page.tap('#tb-filter');
  await pick(page, 'column 7');
  await page.tap('#tb-filter');
  await page.tap('#tb-qto');
  await page.waitForTimeout(150);
  for (const x of ['#q-close', '#close', ...['hide', 'isolate', 'cut'].map((a) => `#panel .pk-main[data-act="${a}"]`)]) assert.ok(await inReach(page, x), x);
  const [q, p] = [await box(page, '#qto'), await box(page, '#panel')];
  assert.ok(q.x + q.width <= p.x, JSON.stringify([q, p]));
  await s.close();
});
