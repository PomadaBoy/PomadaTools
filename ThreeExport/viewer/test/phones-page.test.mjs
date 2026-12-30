// Phones: every panel and button can be used. The page in a phone's browser with touch, upright (375 x 812,
// and lower ones) and sideways (812 x 375, and smaller ones), tapped and swiped as a finger does: the card open beside an
// Element's details, a Zone's Values, the prompt of a section box's arrow, the menu of the bubble.
//   node build.mjs && node --test test/phones-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open } = pages('phones');
before(up);
after(down);

const UPRIGHT = { width: 375, height: 812 }, SIDEWAYS = { width: 812, height: 375 };
// a slab, walls on it, and columns of many types: lists longer than a phone's screen
const HOUSE = [
  { id: 1, name: 'slab', category: 'Floors', at: [0, 0, 0], size: [12, 1, 12] },
  { id: 2, name: 'wall', at: [0, 1, 0], size: [12, 3, 1] }, { id: 3, name: 'wall 2', at: [0, 1, 11], size: [12, 3, 1] },
  ...Array.from({ length: 16 }, (_, i) => ({ id: 10 + i, name: `column ${i + 1}`, category: 'Columns', at: [1 + (i % 4) * 3, 1, 2 + Math.floor(i / 4) * 2.5], size: [0.5, 3, 0.5] })),
];

const phone = (files, viewport = UPRIGHT) => open(files, { viewport, mobile: true });
const state = (page) => page.evaluate(() => window.viewer.state());
const selection = async (page) => (await state(page)).selection.map(Number);
/** A finger on the model at (x, y) of the screen; the click such a tap brings is let pass (the viewer takes none for half a second). */
async function tapModel(page, x, y) {
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(550);
}
/** A finger on the slab: on a side of it that faces the reader, where nothing is in front. */
async function tapSlab(page) {
  const [x, , z] = (await page.evaluate(() => window.viewer.camera())).position;
  await tapModel(page, ...await page.evaluate((q) => window.viewer.project(q), x > 12 ? [12, 0.5, 6] : z > 12 ? [6, 0.5, 12] : x < 0 ? [0, 0.5, 6] : [6, 0.5, 0]));
}
/** A finger down at (x, y), moved by dy in `ms`, resting a moment (a list that glides on takes the next tap to stop), and up. */
async function swipe(page, [x, y], dy, ms = 160) {
  const cdp = await page.context().newCDPSession(page), n = Math.max(4, Math.round(ms / 16));
  const send = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at == null ? [] : [{ x, y: at }] });
  await send('touchStart', y);
  for (let i = 1; i <= n; i++) { await page.waitForTimeout(16); await send('touchMove', y + (dy * i) / n); }
  await page.waitForTimeout(150);
  await send('touchEnd');
  await cdp.detach();
  await page.waitForTimeout(80);
}
const middle = async (page, what) => { const b = await page.locator(what).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
/**
 * What of these elements a finger can't get at: outside the screen, cut off by what scrolls them, or under
 * something else (looked at in the middle and near the top and the bottom edge). [] when it gets at all.
 */
const outOfReach = (page, what) => page.$$eval(what, (list) => list.filter((el) => el.getClientRects().length).flatMap((el) => {
  const r = el.getBoundingClientRect(), name = el.textContent.trim().slice(0, 30) || el.id || el.className;
  if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) return [`${name}: outside (${[r.left, r.top, r.right, r.bottom].map(Math.round)})`];
  const over = [r.top + 3, r.top + r.height / 2, r.bottom - 3].map((y) => document.elementFromPoint(r.left + r.width / 2, y)).find((e) => !el.contains(e));
  return over === undefined ? [] : [`${name}: under ${over?.id || over?.className || over?.tagName}`];
}));
/** The small title of the details: a category, or Zone; null when they are closed. */
const details = async (page) => (await page.isVisible('#panel') ? page.textContent('#panel .chip') : null);

/** A filter, a colour, Isolate and a cut on, and the slab selected. */
async function lotsOn(page) {
  await page.tap('#tb-filter');
  await page.tap('#f-facets details >> nth=0');
  await page.locator('#f-facets details').first().locator('label', { hasText: 'Walls' }).tap();
  await page.tap('#tb-colour');
  await page.tap('#c-quick [data-field="Type"]');
  await page.tap('#tb-colour');
  await tapSlab(page);
  assert.deepEqual(await selection(page), [1]);
  await page.tap('#panel .pk-more[data-act="isolate"]');
  await page.tap('#pk-menu [data-scope="category"]');
  await page.tap('#panel .pk-main[data-act="cut"]');
  await page.waitForTimeout(80);
  assert.equal(await page.textContent('#vis-text'), 'Filter: 17 of 19 · Colour: Type · Isolated: 1 element · Cuts: 1');
}

// ---------- upright, a lot switched on ----------
for (const viewport of [UPRIGHT, { width: 375, height: 667 }, { width: 360, height: 640 }]) {
  test(`upright ${viewport.width} x ${viewport.height}, a filter, a colour, Isolate, a cut and an Element selected: the card open can be used and scrolled, the details too, and nothing goes to make room`, async () => {
    const s = await phone([boxes('Lots', HOUSE)], viewport), { page } = s;
    const view = await page.locator('#viewport canvas').boundingBox();
    await lotsOn(page);
    const tall = viewport.height > 800;
    for (const card of ['files', 'explode', 'filter', 'colour', 'cuts', 'measure', 'zones', 'clashes', 'views']) {
      if (await page.isHidden(`#${card}`)) await page.tap(`#tb-${card}`);
      await page.waitForTimeout(60);
      assert.equal(await details(page), 'Floors', card);
      const [c, d] = [await page.locator(`#${card}`).boundingBox(), await page.locator('#panel').boundingBox()];
      assert.ok(c, `${card} is open`);
      const at = `${card}: ${JSON.stringify(c)}, details ${JSON.stringify(d)}`;
      // its title and four lines at least, or all of it
      const hidden = await page.$eval(`#${card}`, (el) => { const b = el.querySelector('.f-body, ul:not([hidden])') ?? el; return b.scrollHeight - b.clientHeight; });
      assert.ok(c.height >= (tall ? 195 : 160) || hidden <= 0, at);
      assert.ok(c.y + c.height <= d.y && d.y + d.height <= viewport.height, `one under the other: ${at}`);
      assert.ok(d.height >= (tall ? 260 : 160), `the details keep room too: ${at}`);
      assert.deepEqual(await outOfReach(page, `#head button, #tools .tool, #${card} header button, #panel .p-close`), [], card);
      const dot = await page.locator('#pick-dot').boundingBox(), seen = await page.$eval('#pick-dot', (el) => getComputedStyle(el).visibility === 'visible');
      assert.ok(!seen || dot.y + dot.height <= c.y || dot.y >= c.y + c.height, `the dot where the Element was tapped is not drawn over the card: ${at}, dot ${JSON.stringify(dot)}`);
      if (hidden <= 0) continue;
      // a finger scrolls it to its end
      const body = page.locator(`#${card} .f-body`), top = () => body.evaluate((b) => b.scrollTop);
      const b = await body.boundingBox();
      await swipe(page, [b.x + 8, b.y + b.height - 12], -80);
      assert.ok(await top() > 0, `${card} scrolls`);
      await body.evaluate((el) => { el.scrollTop = el.scrollHeight; });
      const last = await body.evaluate((el) => [...el.children].filter((x) => x.getClientRects().length).at(-1).getBoundingClientRect().bottom);
      assert.ok(last <= c.y + c.height + 1, `${card}: its last line comes into view`);
    }
    // with the card closed the details take their room back: 58 % of the screen, or up to the tools
    await page.tap('#tb-views');
    await page.waitForTimeout(60);
    const alone = await page.locator('#panel').boundingBox(), tools = await page.locator('#tools').boundingBox();
    assert.ok(Math.abs(alone.height - Math.min(viewport.height * 0.58, alone.y + alone.height - (tools.y + tools.height) - 10)) < 1, JSON.stringify([alone, tools]));
    // Quantities too: above the details, some of its rows in sight, the rest scrolled to
    await page.tap('#tb-qto');
    await page.tap('#q-scope [data-scope="all"]');
    await page.waitForTimeout(60);
    assert.equal(await details(page), 'Floors');
    const [q, d] = [await page.locator('#qto').boundingBox(), await page.locator('#panel').boundingBox()], at = `the table ${JSON.stringify(q)}, details ${JSON.stringify(d)}`;
    assert.ok(q.y + q.height <= d.y && d.height >= 140, at);
    assert.deepEqual(await outOfReach(page, '#head button, #tools .tool, #qto header button, #panel .p-close'), [], at);
    const rows = await page.$$eval('#q-table tbody tr', (l) => l.filter((tr) => { const b = tr.getBoundingClientRect(); return tr.contains(document.elementFromPoint(b.left + 40, b.top + b.height / 2)); }).length);
    assert.ok(rows >= (tall ? 3 : 1), `${rows} rows in sight, ${at}`);
    const w = await page.locator('.q-wrap').boundingBox();
    await swipe(page, [w.x + 60, w.y + w.height - 34], -60);
    assert.ok(await page.$eval('.q-wrap', (b) => b.scrollTop) > 0, 'its rows scroll');
    await page.tap('#q-close');
    // Settings, which open in the top bar and scroll: every line of them can be got at, the tools and the details' × too
    await page.tap('#settings-toggle');
    await page.waitForTimeout(60);
    assert.deepEqual([await details(page), await outOfReach(page, '#head .row button, #tools .tool, #panel .p-close')], ['Floors', []]);
    for (const line of await page.locator('#settings :is(input, select, button, summary):visible').all()) {
      await line.scrollIntoViewIfNeeded();
      assert.ok(await line.evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }), `in reach: ${await line.evaluate((el) => el.textContent.trim().slice(0, 30) || el.outerHTML.slice(0, 80))}`);
    }
    // and the ▼ menus of the details are whole while they are open
    await page.locator('#panel .pk-more[data-act="hide"]').scrollIntoViewIfNeeded();
    await page.touchscreen.tap(...await middle(page, '#panel .pk-more[data-act="hide"]'));
    assert.equal(await page.locator('#pk-menu button').count(), 5);
    assert.deepEqual(await outOfReach(page, '#pk-menu button'), []);
    await page.touchscreen.tap(...await middle(page, '#panel .pk-more[data-act="hide"]'));
    await page.tap('#settings-toggle');
    await page.waitForTimeout(60);
    // what is on is said in full, the panels float: the view is the whole screen
    assert.equal(await page.$eval('#vis-text', (t) => t.scrollWidth > t.clientWidth || t.scrollHeight > t.clientHeight + 1), false);
    assert.deepEqual(await page.locator('#viewport canvas').boundingBox(), view);
    assert.deepEqual([view.width, view.height], [viewport.width, viewport.height]);
    await s.close();
  });
}

// ---------- a Zone's Values ----------
/** Heights 0 to 2 m made a Zone, its Values open; with the slab selected first, or nothing. */
async function valuesOpen(s, selected) {
  const { page } = s;
  if (selected) {
    if (await page.isVisible('#zones')) await page.tap('#tb-zones');   // it lies over the model
    await tapSlab(page);
    assert.deepEqual([await selection(page), await details(page)], [[1], 'Floors']);
  }
  if (await page.isHidden('#zones')) await page.tap('#tb-zones');
  if (!await page.locator('#z-list li').count()) {
    await page.tap('#z-heights');
    await page.fill('#z-from', '0');
    await page.fill('#z-to', '2');
    await page.tap('#z-form button[type="submit"]');
    await s.settled();
    if (selected) assert.equal((await selection(page)).length, 1);
  }
  await page.tap('#z-list li [data-za="values"]');
  await page.waitForTimeout(80);
  assert.equal(await details(page), 'Zone');
}
const WAYS = {
  '×': async (page) => { assert.deepEqual(await outOfReach(page, '#close'), []); await page.touchscreen.tap(...await middle(page, '#close')); },
  'a swipe down': async (page) => { const [x, y] = await middle(page, '#panel .p-head'); await swipe(page, [x, y], 150); },
  Back: (page) => page.goBack(),
};
for (const [way, close] of Object.entries(WAYS)) {
  test(`a Zone's Values on a phone: ${way} closes them and leaves the Selection as it was; the next Back closes the details, and not the page`, async () => {
    const s = await phone([boxes('Values', HOUSE)]), { page } = s;
    // every entry added to the history: whether a finger had just been on the page (a browser's Back passes over the others)
    await page.evaluate(() => {
      window.entries = [];
      const push = history.pushState.bind(history);
      history.pushState = (...a) => { window.entries.push(navigator.userActivation.isActive); push(...a); };
    });
    const entries = () => page.evaluate(() => [history.state?.rteSheet != null, window.entries.every(Boolean)]);
    const start = await entries();
    assert.deepEqual(start, [false, true]);

    // with nothing selected: no details at all after it
    await valuesOpen(s, false);
    assert.ok((await page.locator('#zones').boundingBox()).y + (await page.locator('#zones').boundingBox()).height <= (await page.locator('#panel').boundingBox()).y, 'one under the other');
    await close(page);
    await page.waitForSelector('#panel', { state: 'hidden', timeout: 3000 });
    await page.waitForTimeout(80);
    assert.deepEqual([await selection(page), await entries()], [[], start], 'and its entry is gone');

    // with an Element selected: its details again, in their place; then Back closes those
    await valuesOpen(s, true);
    const was = await selection(page);
    await close(page);
    await page.waitForFunction(() => document.querySelector('#panel .chip')?.textContent !== 'Zone', null, { timeout: 3000 });
    await page.waitForTimeout(80);
    assert.deepEqual([await selection(page), await details(page)], [was, 'Floors']);
    assert.equal(await page.$eval('#panel', (p) => p.style.transform), '');
    assert.deepEqual(await outOfReach(page, '#close'), []);
    assert.deepEqual(await entries(), [true, true]);
    await page.goBack();
    await page.waitForSelector('#panel', { state: 'hidden', timeout: 3000 });
    await page.waitForTimeout(80);
    assert.deepEqual([await selection(page), await entries()], [[], start]);
    assert.equal(await page.evaluate(() => window.viewer.models().length), 1, 'the page is still there');
    await s.close();
  });
}

test('a Zone\'s Values on a phone: a short pull on their title leaves them open; another Element tapped takes their place, and one Back closes its details', async () => {
  const s = await phone([boxes('Values 2', HOUSE)]), { page } = s;
  await valuesOpen(s, true);
  const [x, y] = await middle(page, '#panel .p-head');
  await swipe(page, [x, y], 30, 400);
  assert.deepEqual([await details(page), await page.$eval('#panel', (p) => p.style.transform)], ['Zone', '']);
  await page.tap('#tb-filter');
  await page.locator('#f-list button', { hasText: 'column 7' }).first().tap();
  await page.waitForTimeout(80);
  assert.deepEqual([await details(page), await selection(page)], ['Columns', [16]]);
  await page.goBack();
  await page.waitForSelector('#panel', { state: 'hidden', timeout: 3000 });
  await page.waitForTimeout(80);
  assert.deepEqual([await selection(page), await page.evaluate(() => history.state?.rteSheet ?? null)], [[], null]);
  // the browser's Forward opens nothing and closes nothing; Back works after it as before
  const at = async () => { await page.waitForTimeout(150); return [await details(page), await selection(page)]; };
  await page.goForward();
  assert.deepEqual(await at(), [null, []]);
  await page.tap('#tb-filter');
  await page.tap('#fit');   // (picked from the list, the column was zoomed to)
  await page.waitForTimeout(80);
  await valuesOpen(s, true);
  await page.goBack();
  assert.deepEqual(await at(), ['Floors', [1]]);
  await page.goForward();
  assert.deepEqual(await at(), ['Floors', [1]]);
  await page.goBack();
  assert.deepEqual(await at(), [null, []]);
  await s.close();
});

// ---------- the prompt of a section box's arrow ----------
test('375 px wide: nothing of the prompt of a section box\'s arrow is outside the screen, whichever arrow; Fit to an element can be tapped', async () => {
  const s = await phone([boxes('Prompt', HOUSE)]), { page } = s;
  await tapSlab(page);
  await page.tap('#panel .pk-more[data-act="cut"]');
  await page.tap('#pk-menu [data-scope="box"]');
  await page.tap('#close');
  if (await page.isVisible('#cuts')) await page.tap('#tb-cuts');
  await page.waitForTimeout(700);   // (the view flies to the box: into what the details left free, small)
  await page.tap('#fit');
  await page.waitForTimeout(700);
  const arrows = (await page.evaluate(() => window.viewer.handles())).filter((h) => h.kind === 'box' && ['min', 'max'].includes(h.side));
  let seen = 0;
  for (const { axis, side, at } of arrows) {
    if (!await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName === 'CANVAS', at)) continue;
    await page.touchscreen.tap(...at);
    await page.waitForTimeout(60);
    if (await page.isHidden('#cut-move')) continue;   // (behind another arrow, or the model)
    seen++;
    assert.deepEqual(await outOfReach(page, '#cut-move, #cut-move input, #cut-move button'), [], `${axis} ${side}`);
    assert.equal(await page.$eval('#cut-move', (el) => el.scrollWidth <= el.clientWidth), true, `${axis} ${side}: nothing sticks out of it`);
    assert.ok(await page.$eval('#cut-move input', (i) => parseFloat(getComputedStyle(i).fontSize)) >= 16, 'a tap on its field does not zoom the page');
    await page.keyboard.press('Escape');
    assert.equal(await page.isHidden('#cut-move'), true);
  }
  assert.ok(seen >= 3, `${seen} arrows tried`);
  // its last button works
  const side = arrows.find((h) => h.axis === 'x' && h.side === 'max');
  await page.touchscreen.tap(...side.at);
  await page.touchscreen.tap(...await middle(page, '#cut-move [data-a="fit"]'));
  await page.waitForTimeout(60);
  assert.equal((await page.evaluate(() => window.viewer.align()))?.kind, 'fit');
  await s.close();
});

// ---------- sideways: the menu of the bubble ----------
const WALL = [{ id: 1, name: 'big', at: [0, 0, 0], size: [200, 200, 1] }];
const closeUp = async (page) => { await page.evaluate(() => window.viewer.fitBox([90, 90, 0], [110, 110, 1])); await page.waitForTimeout(80); };
test('a tablet: every line of the bubble\'s menus can be seen and tapped, wherever the bubble is', async () => {
  // a wall that fills the view; two files, for the line Same file
  const s = await phone([boxes('Side', WALL), boxes('Other', [{ id: 5, name: 'far', at: [300, 0, 0], size: [1, 1, 1] }])], { width: 812, height: 500 }), { page } = s;
  await closeUp(page);
  const bar = async () => { const b = await page.locator('#head').boundingBox(); return b.y + b.height; };
  let below = 0, beside = 0;
  for (let y = 70; y <= 475; y += 35) {
    const at = [230, y];
    const free = await page.evaluate(([a, b]) => document.elementFromPoint(a, b)?.tagName === 'CANVAS', at);
    if (!free) continue;
    await tapModel(page, ...at);
    assert.deepEqual(await selection(page), [1]);
    for (const act of ['hide', 'isolate', 'cut']) {
      const more = `#pick .pk-more[data-act="${act}"]`;
      await page.touchscreen.tap(...await middle(page, more));
      const lines = await page.locator('#pk-menu button').allTextContents();
      assert.equal(lines.length, act === 'cut' ? 2 : 6, lines.join());
      const [menu, bubble] = [await page.locator('#pk-menu').boundingBox(), await page.locator('#pick').boundingBox()];
      const where = `the point at ${y}, ${act}: the menu ${JSON.stringify(menu)}, the bubble ${JSON.stringify(bubble)}`;
      assert.deepEqual(await outOfReach(page, '#pk-menu button'), [], where);
      assert.ok(menu.y >= await bar(), `under the top bar: ${where}`);
      // the bubble stays in sight beside it: a second tap on its ▼ closes the menu
      if (menu.y >= bubble.y + bubble.height - 2) below++;
      else if (menu.y < bubble.y + bubble.height && menu.y + menu.height > bubble.y) beside++;
      assert.deepEqual(await outOfReach(page, more), [], where);
      await page.touchscreen.tap(...await middle(page, more));
      assert.equal(await page.isHidden('#pk-menu'), true);
    }
  }
  assert.ok(below && beside, `under the bubble ${below} times, beside it ${beside}`);
  // its first line works
  await page.touchscreen.tap(...await middle(page, '#pick .pk-more[data-act="hide"]'));
  await page.touchscreen.tap(...await middle(page, '#pk-menu button >> nth=0'));
  assert.equal((await state(page)).hidden, 1);
  await s.close();
});

test('sideways on a very low screen: a menu of the details too tall for it scrolls to its last line', async () => {
  const s = await phone([boxes('Low', WALL), boxes('Other 2', [{ id: 5, name: 'far', at: [300, 0, 0], size: [1, 1, 1] }])], { width: 730, height: 220 }), { page } = s;
  await closeUp(page);
  await tapModel(page, 200, 150);
  assert.deepEqual(await selection(page), [1]);
  assert.equal(await page.isHidden('#pick'), true);
  await page.touchscreen.tap(...await middle(page, '#panel .pk-more[data-act="hide"]'));
  const head = await page.locator('#head').boundingBox(), menu = await page.locator('#pk-menu').boundingBox();
  assert.ok(menu.y >= head.y + head.height && menu.y + menu.height <= 220, JSON.stringify(menu));
  await page.locator('#pk-menu button').last().scrollIntoViewIfNeeded();
  assert.deepEqual(await outOfReach(page, '#pk-menu button:last-child'), []);
  await s.close();
});

// ---------- held sideways: Back, and a panel beside the details ----------
const entry = (page) => page.evaluate(() => history.state?.rteSheet ?? null);
/** The phone turned; the page has a moment to take it in. */
const turn = async (page, to) => { await page.setViewportSize(to); await page.waitForTimeout(150); };
const TURNS = {
  'held sideways all the time': [],
  'turned upright while they are open': [UPRIGHT],
  'turned upright and back': [UPRIGHT, SIDEWAYS],
};
for (const size of [SIDEWAYS, { width: 667, height: 375 }, { width: 640, height: 360 }]) {
  for (const [how, turns] of Object.entries(TURNS)) {
    test(`sideways ${size.width} x ${size.height}, ${how}: Back closes a Zone's Values, then the details, and not the page`, async () => {
      const s = await phone([boxes('Back', HOUSE)], size), { page } = s;
      const upright = { width: size.height, height: size.width };
      await valuesOpen(s, true);
      for (const t of turns) await turn(page, t === UPRIGHT ? upright : size);
      await page.goBack();
      await page.waitForTimeout(150);
      assert.deepEqual([await details(page), (await selection(page)).length], ['Floors', 1]);
      await page.goBack();
      await page.waitForTimeout(150);
      assert.deepEqual([await details(page), await selection(page), await entry(page)], [null, [], null]);
      assert.equal(await page.locator('#z-list li').count(), 1, 'the page is still there, with its Zone');
      // closed with ×: no entry stays behind
      if (await page.isVisible('#zones')) await page.tap('#tb-zones');
      await tapSlab(page);
      assert.notEqual(await entry(page), null);
      await page.tap('#close');
      await page.waitForTimeout(150);
      assert.deepEqual([await details(page), await entry(page)], [null, null]);
      await s.close();
    });
  }
}
test('selected upright, the phone then turned sideways: Back closes the details, and not the page', async () => {
  const s = await phone([boxes('Back 2', HOUSE)]), { page } = s;
  await tapSlab(page);
  await turn(page, SIDEWAYS);
  await page.goBack();
  await page.waitForTimeout(150);
  assert.deepEqual([await details(page), await selection(page), (await page.evaluate(() => window.viewer.models())).length], [null, [], 1]);
  await s.close();
});
test('a PC, a low PC window and a tablet: nothing selected adds to the browser\'s history', async () => {
  for (const [viewport, mobile] of [[{ width: 1300, height: 850 }, false], [{ width: 812, height: 375 }, false], [{ width: 1024, height: 768 }, true], [{ width: 768, height: 1024 }, true]]) {
    const s = await open([boxes('Back 3', HOUSE)], { viewport, mobile }), { page } = s;
    const was = await page.evaluate(() => history.length);
    await page.click('#tb-filter');
    await page.locator('#f-list button', { hasText: 'column 7' }).first().click();
    await page.waitForTimeout(80);
    assert.deepEqual([await selection(page), await entry(page), await page.evaluate(() => history.length)], [[16], null, was], JSON.stringify(viewport));
    await s.close();
  }
});

for (const viewport of [{ width: 667, height: 375 }, { width: 640, height: 360 }, { width: 640, height: 280 }, { width: 568, height: 320 }]) {
  test(`sideways ${viewport.width} x ${viewport.height}, a lot switched on and an Element selected: the card open and the details beside each other, both can be used and scrolled, every button in sight`, async () => {
    const s = await phone([boxes('Beside', HOUSE)], viewport), { page } = s;
    const view = await page.locator('#viewport canvas').boundingBox();
    await lotsOn(page);
    const HEAD = '#head .row button', room = viewport.height - 80;
    /** Beside each other, both as tall as the screen lets them, or all of what is in them. */
    const beside = async (card, body) => {
      const [c, d] = [await page.locator(card).boundingBox(), await page.locator('#panel').boundingBox()], at = `${card}: ${JSON.stringify(c)}, details ${JSON.stringify(d)}`;
      assert.ok(c.x + c.width <= d.x && d.x + d.width <= viewport.width && c.y + c.height <= viewport.height && d.y + d.height <= viewport.height, at);
      assert.ok(c.width >= 220 && d.width >= 220 && d.height >= room, at);
      const hidden = await page.$eval(body, (b) => b.scrollHeight - b.clientHeight);
      assert.ok(c.height >= room || hidden <= 0, at);
      assert.deepEqual(await outOfReach(page, `${HEAD}, ${card} header button, #panel .p-close`), [], at);
      const past = await page.$$eval(`${card} :is(button, input, select), #panel :is(button, input, select)`, (l) => l.filter((e) => {
        const box = e.closest('.card').getBoundingClientRect(), r = e.getBoundingClientRect();
        return r.width && !e.closest('.q-wrap, .acts') && (r.left < box.left || r.right > box.right);
      }).map((e) => e.textContent.trim() || e.title || e.id));
      assert.deepEqual(past, [], `past the edge of its panel, ${at}`);
      return hidden;
    };
    for (const card of ['files', 'explode', 'filter', 'colour', 'cuts', 'measure', 'zones', 'clashes', 'views']) {   // (Areas lets the Selection go)
      if (await page.isHidden(`#${card}`)) await page.tap(`#tb-${card}`);
      await page.waitForTimeout(60);
      assert.equal(await details(page), 'Floors', card);
      if (await beside(`#${card}`, `#${card}`) < 0) continue;
      const body = page.locator(`#${card} .f-body`);
      if (!await body.count() || await body.evaluate((b) => b.scrollHeight - b.clientHeight) <= 30) continue;
      const b = await body.boundingBox();
      await body.evaluate((el) => { el.scrollTop = 0; });
      await swipe(page, [b.x + 8, b.y + b.height - 12], -80);
      assert.ok(await body.evaluate((el) => el.scrollTop) > 0, `${card} scrolls`);
    }
    // the details scroll too, and Hide, Isolate and Cut are in them, with their menus
    const p = await page.locator('#panel .p-body').boundingBox();
    await swipe(page, [p.x + 8, p.y + p.height - 12], -80);
    assert.ok(await page.$eval('#panel .p-body', (b) => b.scrollTop) > 0);
    assert.equal(await page.isHidden('#pick'), true);
    await page.locator('#panel .pk-more[data-act="hide"]').scrollIntoViewIfNeeded();
    await page.touchscreen.tap(...await middle(page, '#panel .pk-more[data-act="hide"]'));
    assert.deepEqual([await page.locator('#pk-menu button').count(), await outOfReach(page, '#pk-menu button')], [5, []]);
    await page.touchscreen.tap(...await middle(page, '#panel .pk-more[data-act="hide"]'));
    // Quantities in the card's place, with rows in sight
    await page.tap('#tb-qto');
    await page.tap('#q-scope [data-scope="all"]');
    await page.waitForTimeout(60);
    assert.equal(await page.isHidden('#views'), true);
    await beside('#qto', '#qto');
    const rows = await page.$$eval('#q-table tbody tr', (l) => l.filter((tr) => { const b = tr.getBoundingClientRect(); return tr.contains(document.elementFromPoint(b.left + 40, b.top + b.height / 2)); }).length);
    assert.ok(rows >= 1, `${rows} rows in sight`);
    const w = await page.locator('.q-wrap').boundingBox();
    await swipe(page, [w.x + 60, w.y + w.height - 34], -40);
    assert.ok(await page.$eval('.q-wrap', (b) => b.scrollTop) > 0, 'its rows scroll');
    await page.tap('#q-close');
    // what is on is said in full; the panels float: the view keeps its size
    assert.equal(await page.$eval('#vis-text', (t) => t.scrollWidth > t.clientWidth || t.scrollHeight > t.clientHeight + 1), false);
    assert.deepEqual(await page.locator('#viewport canvas').boundingBox(), view);
    // the tools there is no room for are scrolled to; Settings and what opens under the title are inside the screen
    await page.tap('#tb-files');
    assert.equal(await page.isVisible('#files'), true);
    await page.tap('#settings-toggle');
    const set = await page.locator('#settings').boundingBox();
    assert.ok(set.x >= 0 && set.x + set.width <= viewport.width && set.y + set.height <= viewport.height, JSON.stringify(set));
    await s.close();
  });
}
test('small phones sideways, a Zone\'s Values open and nothing selected: the Zones card, and Quantities, beside them and not over them', async () => {
  for (const viewport of [{ width: 667, height: 375 }, { width: 640, height: 360 }, { width: 480, height: 320 }]) {
    const s = await phone([boxes('Alone', HOUSE)], viewport), { page } = s;
    await valuesOpen(s, false);
    for (const card of ['zones', 'qto']) {
      if (await page.isHidden(`#${card}`)) await page.tap(`#tb-${card}`);
      await page.waitForTimeout(60);
      assert.equal(await details(page), 'Zone');
      const [c, d] = [await page.locator(`#${card}`).boundingBox(), await page.locator('#panel').boundingBox()];
      assert.ok(c.x + c.width <= d.x, `${viewport.width}: ${card} ${JSON.stringify(c)}, details ${JSON.stringify(d)}`);
      assert.deepEqual(await outOfReach(page, `#${card} header button, #panel .p-close`), [], `${viewport.width}: ${card}`);
    }
    await s.close();
  }
});
test('small phones sideways: Quantities\' grouping and columns are whole when scrolled to; so is every colour picker\'s control', async () => {
  for (const viewport of [{ width: 480, height: 320 }, { width: 568, height: 320 }, { width: 640, height: 280 }]) {
    const s = await phone([boxes('Low bar', HOUSE)], viewport), { page } = s;
    await lotsOn(page);
    /** Each of these scrolled to and seen whole. */
    const each = async (what) => {
      for (const el of await page.locator(what).all()) {
        if (!await el.isVisible()) continue;
        await el.scrollIntoViewIfNeeded();
        const hit = await el.evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && [r.top + 3, r.bottom - 3].every((y) => { const o = document.elementFromPoint(r.left + r.width / 2, y); return e.contains(o) || o?.closest('label')?.contains(e); }); });
        assert.ok(hit, `${JSON.stringify(viewport)}: ${await el.evaluate((e) => e.textContent.trim().slice(0, 30) || e.id || e.outerHTML.slice(0, 80))}`);
      }
    };
    await page.tap('#tb-qto');
    await page.tap('#q-setup');
    await page.waitForTimeout(60);
    await each('#q-bar :is(button, input, select)');
    await page.tap('#tb-colour');
    await page.locator('#c-legend button.sw').first().tap();
    assert.equal(await page.isVisible('#cpick'), true);
    await each('#cpick :is([role="tab"], input[type="range"], #cp-grid button:last-child)');
    await s.close();
  }
});
test('Properties folded away on a tablet: a phone held sideways, small or large, has no place for the tab, and shows them', async () => {
  const s = await phone([boxes('Folded', HOUSE)], { width: 1000, height: 700 }), { page } = s;
  await tapSlab(page);
  await page.tap('#panel .p-fold');
  assert.equal(await page.isHidden('#panel'), true);
  for (const size of [SIDEWAYS, { width: 640, height: 360 }]) {
    await turn(page, size);
    assert.deepEqual([await page.isVisible('#panel'), await page.isHidden('#props-tab')], [true, true]);
  }
  await page.tap('#close');
  assert.equal(await page.isHidden('#panel'), true);
  await s.close();
});

test('Hide, Isolate and Cut in the details: their icons have their full size, and nothing of the row is cut off', async () => {
  for (const viewport of [{ width: 320, height: 568 }, { width: 360, height: 640 }, UPRIGHT, { width: 412, height: 915 }, { width: 568, height: 320 }, { width: 640, height: 360 }]) {
    const s = await phone([boxes('Icons', HOUSE)], viewport), { page } = s;
    await tapSlab(page);
    if (viewport.width > viewport.height) await page.tap('#tb-filter');   // (the narrowest they get there)
    const row = await page.$$eval('#panel .pactions .split', (l) => {
      const box = l[0].parentElement.getBoundingClientRect();
      return l.map((x) => {
        const [svg, main, more, r] = [x.querySelector('svg'), x.querySelector('.pk-main'), x.querySelector('.pk-more'), x.getBoundingClientRect()], i = svg.getBoundingClientRect();
        return { icon: [i.width, i.height], cut: main.scrollWidth > main.clientWidth || x.scrollWidth > x.clientWidth || r.left < box.left - 0.5 || r.right > box.right + 0.5, more: more.getBoundingClientRect().width >= 20, top: Math.round(r.top) };
      });
    });
    assert.deepEqual(row.map((x) => [x.icon, x.cut, x.more, x.top]), row.map(() => [[18, 18], false, true, row[0].top]), JSON.stringify([viewport, row]));
    await s.close();
  }
});
