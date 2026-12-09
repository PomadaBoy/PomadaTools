// IFC 4.3 alignment axes: the geometry (src/ifc/alignment.js), the converter on a sample with
// known answers (ifc-sample.mjs), and the axis in the page with its stations and tree row.
//   dotnet test ../tests/RevitThreeExport.Tests && node --test test/alignment.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import * as WebIFC from 'web-ifc';
import { convertIfc } from '../src/ifc/convert.js';
import { horizontalSegment, heightAt, alignmentAxis, stationText, stationMarks, autoInterval, pointAlong } from '../src/ifc/alignment.js';
import { sampleAlignmentIfc, SAMPLE_ALIGNMENT } from './ifc-sample.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', '..', 'tests', 'out');
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const close = (a, b, tol, msg) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= tol, `${msg}: ${a} vs ${b}`));

// ---------- geometry ----------
test('alignment: lines, arcs and transitions end where the next segment says it starts', () => {
  // from buildingSMART's IFC 4.3 sample "fixed reference swept area solid": each segment's
  // declared start point is where the one before it must end
  const spiral = horizontalSegment({ x: 400, y: 0, dir: 0, r0: 0, r1: -500, length: 150, type: 'CLOTHOID' });
  close(spiral.at(150).slice(0, 2), [549.662851380011, -7.48795505445], 1e-9, 'clothoid to R -500');
  close([spiral.at(150)[2]], [-0.15], 1e-12, 'its heading: 150 / (2 · 500)');
  const arc = horizontalSegment({ x: 549.662851380011, y: -7.48795505445, dir: 6.13318530717958, r0: -500, r1: -500, length: 400, type: 'CIRCULARARC' });
  close(arc.at(400).slice(0, 2), [881.65153753789, -211.03194929054], 1e-8, 'arc R -500');
  close(horizontalSegment({ x: 1, y: 2, dir: Math.PI / 2, length: 10, type: 'LINE' }).at(10), [1, 12, Math.PI / 2], 1e-12, 'line');
  // a transition's heading turns by the mean curvature × length whatever its shape
  for (const type of ['CLOTHOID', 'BLOSSCURVE', 'COSINECURVE', 'SINECURVE', 'HELMERTCURVE', 'VIENNESEBEND']) {
    const s = horizontalSegment({ x: 0, y: 0, dir: 0, r0: 0, r1: 100, length: 60, type });
    close([s.at(60)[2]], [0.3], 1e-12, `${type} turns 60 / (2 · 100)`);
    assert.ok(s.at(60)[1] > 0, `${type} turns left for a positive radius`);
  }
  // asked again from the start: the same answer
  close(spiral.at(75), horizontalSegment({ x: 400, y: 0, dir: 0, r0: 0, r1: -500, length: 150, type: 'CLOTHOID' }).at(75), 1e-12, 'again');
});

test('alignment: heights along gradients, parabolas and circular arcs; beyond the ends along the gradient', () => {
  const v = [
    { start: 0, length: 449.999993741124, height: 150, g0: -0.001, g1: -0.001, type: 'CONSTANTGRADIENT' },
    { start: 449.999993741124, length: 100.000006258876, height: 149.550000006261, g0: -9.99999999995544e-4, g1: 4.44444444449813e-4, type: 'CIRCULARARC' },
    { start: 550, length: 400, height: 149.522222225005, g0: 4.44444444449813e-4, g1: 4.44444444449813e-4, type: 'CONSTANTGRADIENT' },
  ];
  close([heightAt(v, 550)], [149.522222225005], 1e-9, 'the arc ends where the next segment starts');
  close([heightAt(v, 950)], [149.7], 1e-8, 'the end');
  close([heightAt(v, -10)], [150.01], 1e-12, 'before the start: along the first gradient');
  const p = [{ start: 0, length: 60, height: 10, g0: 0.02, g1: -0.01, type: 'PARABOLICARC' }];
  close([heightAt(p, 30), heightAt(p, 60), heightAt(p, 70)], [10 + 0.6 - 0.225, 10 + 1.2 - 0.9, 10.3 - 0.1], 1e-12, 'parabola, and past it');
  assert.equal(heightAt([], 5), 0);
});

test('alignment: the axis has every segment end, points along curves, distances along; stations', () => {
  const h = [
    { x: 0, y: 0, dir: 0, r0: 0, r1: 0, length: 100, type: 'LINE', start: 0 },
    { x: 100, y: 0, dir: 0, r0: 50, r1: 50, length: 20, type: 'CIRCULARARC', start: 100 },
  ];
  const v = [{ start: 0, length: 50, height: 0, g0: 0, g1: 0.04, type: 'PARABOLICARC' }, { start: 50, length: 70, height: 1, g0: 0.04, g1: 0.04, type: 'CONSTANTGRADIENT' }];
  const { points, along } = alignmentAxis(h, v, 5);
  assert.deepEqual(along.slice(0, 12), [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 100], 'the parabola in steps, the straight gradient line in one');
  assert.deepEqual(along.slice(11), [100, 105, 110, 115, 120]);
  close(points[11], [100, 0, 3], 1e-12, 'end of the line');
  close(points[10], [50, 0, 1], 1e-12, 'end of the parabola');
  const mid = pointAlong(points, along, 102.5);
  close(mid.at, points[11].map((x, k) => (x + points[12][k]) / 2), 1e-12, 'halfway between two points');
  close(pointAlong(points.flat(), along, 102.5).at, mid.at, 0, 'flat arrays too');

  assert.deepEqual([stationText(3811.25), stationText(-153.1), stationText(0), stationText(1020, 0), stationText(999.996)], ['3+811.25', '-0+153.10', '0+000.00', '1+020', '1+000.00']);
  assert.deepEqual(stationMarks(-153.1, 1029.372, 250).map((m) => [m.station, m.end]),
    [[-153.1, true], [0, false], [250, false], [500, false], [750, false], [876.272, true]]);
  assert.deepEqual([40, 190, 1029, 12000, 1e6].map(autoInterval), [5, 5, 50, 500, 10000]);
});

// ---------- the converter ----------
let api;
before(async () => {
  api = new WebIFC.IfcAPI();
  await api.Init();
  api.SetLogLevel?.(6);
});

test('alignment: an IFC 4.3 file in millimetres and degrees, at state-grid coordinates, placed 1 m up, with a referent', () => {
  const bytes = Buffer.from(sampleAlignmentIfc(), 'latin1');
  const read = (o, n) => new Uint8Array(bytes.buffer, bytes.byteOffset + o, Math.max(0, Math.min(n, bytes.length - o)));
  const { glb, stats } = convertIfc(api, WebIFC, { read, name: 'alignment' });
  assert.equal(stats.alignments, 1);
  const json = JSON.parse(Buffer.from(glb.subarray(20, 20 + new DataView(glb.buffer, glb.byteOffset).getUint32(12, true))).toString('utf8'));
  const root = json.nodes[0].extras;
  const [a] = root.alignments;
  assert.equal(a.name, SAMPLE_ALIGNMENT.name);
  close([a.station, a.length], [SAMPLE_ALIGNMENT.station, SAMPLE_ALIGNMENT.length], 1e-9, 'stations from the referent 20 m along');
  // no mesh: the file is moved near the origin by its axis, so the points stay small
  assert.ok(Math.max(...a.points.map(Math.abs)) < 300, 'small numbers in the file');
  const o = root.revitOffsetMetres;
  const world = (i) => [a.points[3 * i] + o[0], -a.points[3 * i + 2] + o[1], a.points[3 * i + 1] + o[2]];
  for (const { s, p } of SAMPLE_ALIGNMENT.at) {
    const i = a.along.findIndex((x) => Math.abs(x - s) < 1e-6);
    assert.ok(i >= 0, `a point at ${s} m`);
    close(world(i), p, 2e-4, `at ${s} m (the file keeps 0.1 mm)`);
  }
  // straight in plan and in height: one step; from the parabola on, at most 2 m apart
  const at80 = a.along.findIndex((x) => Math.abs(x - 80) < 1e-6);
  assert.equal(at80, 1);
  assert.ok(a.along.slice(at80).every((x, k, l) => k === 0 || x - l[k - 1] <= 2 + 1e-6));
});

// ---------- in the page ----------
let browser;
before(async () => { browser = await chromium.launch({ args }); });
after(async () => { await browser?.close(); });

test('alignment in the page: the axis with its stations; its tree row hides it, zooms to it; Save file keeps it hidden', async () => {
  const file = path.join(out, 'alignment.ifc');
  fs.writeFileSync(file, sampleAlignmentIfc());
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', acceptDownloads: true });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(path.join(out, 'synthetic.html')).href);
  await page.waitForSelector('#status', { state: 'hidden' });
  await page.click('#tb-files');
  await page.setInputFiles('#fl-input', file);
  await page.waitForFunction(() => window.viewer.models().length === 2, null, { timeout: 60000 });
  // the two files are thousands of kilometres apart (the IFC has no survey coordinates): the grid stays light
  assert.ok((await page.evaluate(() => window.viewer.stats())).gridCells <= 200);
  await page.click('#fl-tab-tree');
  const row = '#tree li.t-axis';
  assert.match(await page.textContent(row), /Road axis\s*1\+000\.00 – 1\+190\.00/);
  // zoom to it: the start and end labels and some stations show, none on top of another
  await page.click(`${row} [data-a="pick"]`);
  await page.waitForFunction(() => window.viewer.axes()[0].labelsShown > 3);
  const [ax] = await page.evaluate(() => window.viewer.axes());
  assert.equal(ax.interval, 5);
  assert.deepEqual([ax.labels[0], ax.labels[1], ax.labels.at(-1)], ['Road axis 1+000.00', '1+005', '1+190.00']);
  const boxes = await page.$$eval('.axlabel', (els) => els.filter((e) => e.style.visibility !== 'hidden').map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }));
  for (let i = 0; i < boxes.length; i++) for (let j = 0; j < i; j++) {
    const [a, b] = [boxes[i], boxes[j]];
    assert.ok(a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1], 'labels do not overlap');
  }
  // untick: the axis and its labels go; Save file keeps that
  await page.uncheck(`${row} input`);
  assert.equal((await page.evaluate(() => window.viewer.axes()))[0].shown, false);
  assert.equal(await page.$$eval('.axlabel', (els) => els.filter((e) => e.style.visibility !== 'hidden').length), 0);
  await page.click('#tb-views');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#v-file')]);
  const saved = path.join(out, 'alignment-saved.html');
  await dl.saveAs(saved);
  await page.waitForFunction(() => /^Saved at/.test(document.querySelector('#v-note').textContent));
  assert.deepEqual(errors.filter((e) => !/ERR_FAILED|net::/.test(e)), []);
  await page.close();

  const again = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  await again.route(/^https?:/, (route) => route.abort());
  await again.goto(pathToFileURL(saved).href);
  await again.waitForSelector('#status', { state: 'hidden' });
  const axesAgain = await again.evaluate(() => window.viewer.axes());
  assert.deepEqual(axesAgain.map((x) => [x.name, x.shown]), [['Road axis', false]]);
  await again.click('#tb-views');
  await again.click('#v-home');
  assert.equal((await again.evaluate(() => window.viewer.axes()))[0].shown, false, 'Whole model leaves it off, like a file\'s eye');
  await again.close();
});
