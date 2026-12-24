// The camera's flight (Fit model, a saved View) goes by time, as Explode does: half a second on a
// slow PC and on a quick one, to where it always ended. The page's clock and its frames are the
// test's own here, so a busy PC changes nothing. Drives dist/pb-viewer in headless Chromium.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open: openPage } = pages('flight');
before(up);
after(down);

const near = (a, b, tol = 1e-6) => ['position', 'target'].every((k) => a[k].every((v, i) => Math.abs(v - b[k][i]) <= tol));

async function open() {
  const s = await openPage([boxes('House', [
    { id: '1', name: 'Slab', category: 'Floors', at: [0, 3, 0], size: [10, 0.3, 8] },
    { id: '2', name: 'Low', category: 'Floors', at: [1, 0, 1], size: [6, 0.3, 6] },
  ])]), { page } = s;
  const camera = () => page.evaluate(() => window.viewer.camera());
  const motion = (reducedMotion) => page.emulateMedia({ reducedMotion });
  // a View of one corner, kept from there; then the clock is the test's
  await s.look([0, 3, 0], [1, 4, 1]);
  await page.waitForTimeout(300);
  await s.card('views');
  await page.fill('#v-name', 'Corner');
  await page.press('#v-name', 'Enter');
  await page.evaluate(() => {
    let now = performance.now(), frames = [];
    performance.now = () => now;
    window.requestAnimationFrame = (fn) => frames.push(fn);
    /** The next frame, ms later. */
    window.nextFrame = (ms) => { now += ms; for (const fn of frames.splice(0)) fn(now); return frames.length; };
  });
  await page.waitForTimeout(100);   // (the browser's own frame asked for before)
  assert.ok(await page.evaluate(() => window.nextFrame(16)), 'the page draws by the test\'s frames');
  /** The camera at a far corner, at rest there: where it is. */
  const away = async () => {
    await page.evaluate(() => window.viewer.fitBox([20, 0, 20], [60, 20, 60]));
    for (let i = 0; i < 3; i++) await page.evaluate(() => window.nextFrame(16));
    return camera();
  };
  return Object.assign(s, {
    camera, motion, away,
    /** From away, the button pressed; then a frame every ms until the camera is at `end`: { ms: how long, at: the camera after so many ms }. */
    async fly(press, ms, end) {
      await away();
      await page.evaluate((q) => document.querySelector(q).click(), press);
      const at = new Map([[0, await camera()]]);
      let t = 0;
      while (t < 12000 && !near(at.get(t), end)) {
        await page.evaluate((x) => window.nextFrame(x), ms);
        t = Math.round(t + ms);
        at.set(t, await camera());
      }
      // it is there, and stays
      for (let i = 0; i < 5; i++) await page.evaluate((x) => window.nextFrame(x), ms);
      assert.ok(near(await camera(), end), 'and it stays there');
      return { ms: t, at };
    },
    /** Where it ends: with "reduce motion" on it is there at once, before a frame. */
    async jump(press) {
      await motion('reduce');
      const from = await away();
      await page.evaluate((q) => document.querySelector(q).click(), press);
      const end = await camera();
      assert.ok(!near(from, end, 1), 'away from there, and at once');
      await motion('no-preference');
      return end;
    },
  });
}

for (const [what, press] of [['Fit model', '#fit'], ['a saved View', '#v-list [data-a="go"]']]) {
  test(`${what}: the camera flies in half a second at 5 and at 60 frames a second, and ends where it jumps to with "reduce motion"`, async () => {
    const s = await open(), end = await s.jump(press);
    const slow = await s.fly(press, 200, end), quick = await s.fly(press, 20, end);
    assert.equal(slow.ms, 600, 'at 5 frames a second: the first frame past half a second');
    assert.equal(quick.ms, 500);
    // on the way it is at one place at one time, however many frames there were
    for (const t of [200, 400]) {
      assert.ok(near(slow.at.get(t), quick.at.get(t)), `after ${t} ms: ${slow.at.get(t).position} and ${quick.at.get(t).position}`);
      assert.ok(!near(slow.at.get(t), end, 0.01), `after ${t} ms: on its way, not there`);
    }
    const sixty = await s.fly(press, 1000 / 60, end);
    assert.ok(sixty.ms >= 480 && sixty.ms <= 520, `at 60 frames a second: ${sixty.ms} ms`);
    await s.close();
  });
}

test('a frame whose time is a little before the click that came in it does not move the camera back', async () => {
  const s = await open(), { page } = s;
  await s.motion('no-preference');
  const from = await s.away();
  await page.evaluate(() => { document.querySelector('#fit').click(); window.nextFrame(-12); });
  assert.ok(near(await s.camera(), from), 'where it was');
  await page.evaluate(() => window.nextFrame(112));
  assert.ok(!near(await s.camera(), from, 0.1), 'and on its way with the next');
  await s.close();
});
