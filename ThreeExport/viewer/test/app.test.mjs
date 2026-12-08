// PB Viewer as an app: the page with no model (dist/pb-viewer, written by build.mjs), its start
// screen, the offline copy it downloads, and that copy working from a file with no network.
//   node build.mjs && dotnet test ../tests/RevitThreeExport.Tests && node --test test/app.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { sampleIfc } from './ifc-sample.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', '..', 'tests', 'out');
const dist = path.join(here, '..', 'dist', 'pb-viewer');
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const HOST = 'http://localhost:4310';
// the PB icon, inside the page (not a file next to it), so it travels with every copy
const ICON = /<link rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+">/g;

let browser;
before(async () => { browser = await chromium.launch({ args }); });
after(async () => { await browser?.close(); });

async function page({ hosted = false, file = null } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', acceptDownloads: true, serviceWorkers: 'block' });
  const p = await context.newPage();
  const errors = [];
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.addInitScript(() => { window.showSaveFilePicker = undefined; });
  let network = 0;
  await p.route(/^https?:/, (route) => { if (!/fonts\.(googleapis|gstatic)/.test(route.request().url())) network++; route.abort(); });
  if (hosted) {
    // the hosted app: its own files from dist/pb-viewer
    await p.route(`${HOST}/**`, (route) => {
      const name = new URL(route.request().url()).pathname.slice(1) || 'index.html';
      route.fulfill({ path: path.join(dist, name) });
    });
  }
  await p.goto(hosted ? `${HOST}/` : pathToFileURL(file).href);
  return { page: p, context, errors: () => errors.filter((e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e)), network: () => network };
}

test('app: the page has no model, a place for them, its manifest, worker and notices', () => {
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  assert.ok(!/<script id="model-glb"|__MODEL_BASE64__|__TITLE__/.test(html));
  assert.equal(html.match(/<!--pb-models-here-->/g).length, 1);
  assert.match(html, /<title>PB Viewer<\/title>/);
  assert.match(html, /<link data-app rel="manifest" href="manifest.webmanifest">/);
  assert.equal(html.match(ICON).length, 1, 'one tab icon, inside the page');
  // the same icon as the app's icon.svg, and Revit exports carry it too
  const svg = Buffer.from(html.match(ICON)[0].split('base64,')[1].slice(0, -2), 'base64').toString();
  assert.equal(svg, fs.readFileSync(path.join(dist, 'icon.svg'), 'utf8').replace(/\r\n/g, '\n').trim());
  const exportTemplate = fs.readFileSync(path.join(here, '..', '..', 'src', 'RevitThreeExport', 'Resources', 'viewer.html'), 'utf8');
  assert.equal(exportTemplate.match(ICON).length, 1, 'the Revit export page has the icon');
  assert.equal(html.match(/<script id="ifc-engine-(js|wasm)"[^>]*>H4sI/g).length, 2);
  const manifest = JSON.parse(fs.readFileSync(path.join(dist, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.name, 'PB Viewer');
  for (const icon of manifest.icons) assert.ok(fs.existsSync(path.join(dist, icon.src)), icon.src);
  assert.match(fs.readFileSync(path.join(dist, 'sw.js'), 'utf8'), /const CACHE = 'pb-viewer-[0-9a-f]{12}'/);
  const notices = fs.readFileSync(path.join(dist, 'THIRD-PARTY-NOTICES.txt'), 'utf8');
  for (const lib of ['three ', 'three-mesh-bvh ', 'meshoptimizer ', 'web-ifc ']) assert.ok(notices.includes(`\n${lib}`), lib);
  assert.match(notices, /Mozilla Public License/);
});

test('app: hosted, it starts with Open files and offers an offline copy: one file, no model, nothing only the hosted app needs', async () => {
  const { page: p, context, errors } = await page({ hosted: true });
  await p.waitForSelector('#start:not([hidden])');
  assert.ok(await p.isHidden('#status'));
  assert.ok(await p.isHidden('#side'));
  assert.ok(await p.isVisible('#start-offline'));
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#start-download')]);
  assert.equal(dl.suggestedFilename(), 'PB Viewer.html');
  const copy = path.join(out, 'PB Viewer.html');
  await dl.saveAs(copy);
  const text = fs.readFileSync(copy, 'utf8');
  assert.ok(!/<(link|script)\b[^>]*\bdata-app\b/.test(text), 'no manifest or worker');
  assert.ok(/<(link|script)\b[^>]*\bdata-app\b/.test(fs.readFileSync(path.join(dist, 'index.html'), 'utf8')), 'the hosted page has them');
  assert.equal(text.match(ICON).length, 1, 'the copy keeps the PB icon, inside it');
  assert.equal(text.match(/<!--pb-models-here-->/g).length, 1);
  // (the page's own code has these tags' text too: look for ones with data)
  assert.ok(!/<script id="(rte-views|pb-models)" type="application\/json">\{/.test(text), 'no views, no files');
  assert.equal(text.match(/<script id="ifc-engine-(js|wasm)"[^>]*>H4sI/g).length, 2);
  assert.deepEqual(errors(), []);
  await context.close();
});

test('app: the offline copy from a file, no network: a bad file says so, a dropped IFC starts the scene, Add file, Save file reopens with both', async () => {
  const copy = path.join(out, 'PB Viewer.html');
  assert.ok(fs.existsSync(copy), 'made by the test before');
  const ifcFile = path.join(out, 'sample.ifc');
  fs.writeFileSync(ifcFile, sampleIfc());
  const bad = path.join(out, 'notes.txt');
  fs.writeFileSync(bad, 'not a model');
  const { page: p, context, errors, network } = await page({ file: copy });
  await p.waitForSelector('#start:not([hidden])');
  assert.ok(await p.isHidden('#start-offline'), 'already offline: no copy offered');
  await p.setInputFiles('#start-input', bad);
  await p.waitForFunction(() => /Could not open notes\.txt/.test(document.querySelector('#start-note').textContent));
  assert.ok(await p.isVisible('#start'));
  // drop the IFC on the page
  await p.evaluate(async (text) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], 'sample.ifc'));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, cancelable: true }));
  }, fs.readFileSync(ifcFile, 'latin1'));
  assert.equal(await p.evaluate(() => window.viewer.ready), true);
  await p.waitForSelector('#status', { state: 'hidden' });
  assert.ok(await p.isHidden('#start'));
  assert.ok(await p.isVisible('#side'));
  assert.deepEqual((await p.evaluate(() => window.viewer.models())).map((m) => [m.key, m.name, m.source, m.count]), [['m1', 'sample', 'IFC', 4]]);
  assert.match(await p.textContent('#doc-meta'), /^IFC4 from PB Viewer tests · /);
  // then an export next to it
  await p.click('#tb-files');
  await p.setInputFiles('#fl-input', path.join(out, 'synthetic.glb'));
  await p.waitForFunction(() => window.viewer.models().length === 2);
  await p.click('#tb-views');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#v-file')]);
  assert.equal(dl.suggestedFilename(), 'PB Viewer.html', 'the page keeps its own name');
  const saved = path.join(out, 'app-saved.html');
  await dl.saveAs(saved);
  await p.waitForFunction(() => /^Saved at/.test(document.querySelector('#v-note').textContent));
  assert.equal(network(), 0, 'no network');
  assert.deepEqual(errors(), []);
  await context.close();

  assert.equal(fs.readFileSync(saved, 'utf8').match(ICON).length, 1, 'a saved file keeps the icon');
  const again = await page({ file: saved });
  assert.equal(await again.page.evaluate(() => window.viewer.ready), true);
  assert.match(await again.page.evaluate(() => document.querySelector('link[rel="icon"]').href), /^data:image\/svg\+xml;base64,/);
  assert.ok(await again.page.isHidden('#start'));
  assert.deepEqual((await again.page.evaluate(() => window.viewer.models())).map((m) => [m.key, m.name, m.count]), [['m1', 'sample', 4], ['m2', 'synthetic', 305]]);
  assert.deepEqual(again.errors(), []);
  await again.context.close();
});
