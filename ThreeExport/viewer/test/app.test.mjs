// PB Viewer as an app: the page with no model (dist/pb-viewer, written by build.mjs), its start
// screen, the offline copy it downloads, and that copy working from a file with no network.
//   node build.mjs && dotnet test ../tests/RevitThreeExport.Tests && node --test test/app.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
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

// where an offline copy looks for a newer build
const SITE = 'https://pomadaboy.github.io/pb-viewer/';
const BUILD = /<meta name="pb-viewer-build" content="([0-9a-f]{12})">/;

/** site: what the published PB Viewer answers ({ 'version.json': text, '': page }); none: no internet. */
async function page({ hosted = false, file = null, site = null } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', acceptDownloads: true, serviceWorkers: 'block' });
  const p = await context.newPage();
  const errors = [];
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.addInitScript(() => { window.showSaveFilePicker = undefined; });
  let network = 0;
  const asked = [];   // what it asked the site for
  await p.route(/^https?:/, (route) => {
    const url = route.request().url();
    if (!url.startsWith(SITE)) {
      if (!/fonts\.(googleapis|gstatic)/.test(url)) network++;
      route.abort();
      return;
    }
    const name = url.slice(SITE.length), body = site?.[name];
    asked.push(name);
    // as GitHub Pages answers: readable from any page, a file's too
    if (body == null) route.abort();
    else route.fulfill({ body, contentType: name.endsWith('.json') ? 'application/json' : 'text/html', headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  if (hosted) {
    // the hosted app: its own files from dist/pb-viewer
    await p.route(`${HOST}/**`, (route) => {
      const name = new URL(route.request().url()).pathname.slice(1) || 'index.html';
      route.fulfill({ path: path.join(dist, name) });
    });
  }
  await p.goto(hosted ? `${HOST}/` : pathToFileURL(file).href);
  return { page: p, context, errors: () => errors.filter((e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e)), network: () => network, asked: () => asked };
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
  // the build's name, in the page and in version.json for offline copies to compare (not in exports)
  const { build } = JSON.parse(fs.readFileSync(path.join(dist, 'version.json'), 'utf8'));
  assert.match(build, /^[0-9a-f]{12}$/);
  assert.equal(html.match(BUILD)[1], build);
  assert.ok(!BUILD.test(exportTemplate), 'no build name in the export page');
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
  assert.ok(await p.isHidden('#start-update'), 'the site is the newest');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#start-download')]);
  assert.equal(dl.suggestedFilename(), 'PB Viewer.html');
  const copy = path.join(out, 'PB Viewer.html');
  await dl.saveAs(copy);
  const text = fs.readFileSync(copy, 'utf8');
  assert.ok(!/<(link|script)\b[^>]*\bdata-app\b/.test(text), 'no manifest or worker');
  assert.ok(/<(link|script)\b[^>]*\bdata-app\b/.test(fs.readFileSync(path.join(dist, 'index.html'), 'utf8')), 'the hosted page has them');
  assert.equal(text.match(ICON).length, 1, 'the copy keeps the PB icon, inside it');
  assert.equal(text.match(BUILD)?.[1], JSON.parse(fs.readFileSync(path.join(dist, 'version.json'), 'utf8')).build, 'and the name of its build');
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
  // this test file's own copy: test files run side by side, and one writing the file while another read it broke the read
  const ifcFile = path.join(out, 'app', 'sample.ifc');
  fs.mkdirSync(path.dirname(ifcFile), { recursive: true });
  fs.writeFileSync(ifcFile, sampleIfc());
  const bad = path.join(out, 'notes.txt');
  fs.writeFileSync(bad, 'not a model');
  const { page: p, context, errors, network, asked } = await page({ file: copy });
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
  assert.ok(await p.isVisible('#tools'));
  assert.deepEqual((await p.evaluate(() => window.viewer.models())).map((m) => [m.key, m.name, m.source, m.count]), [['m1', 'sample', 'IFC', 4]]);
  assert.match(await p.textContent('#doc-meta'), /^IFC4 from PB Viewer tests · /);
  // then an export next to it
  await p.click('#tb-files');
  await p.setInputFiles('#fl-input', path.join(out, 'synthetic.glb'));
  await p.waitForFunction(() => window.viewer.models().length === 2);
  await p.click('#tb-views');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#v-file')]);
  assert.equal(dl.suggestedFilename(), 'sample.html', 'called as what is in it: the copy of PB Viewer stays as it is');
  const saved = path.join(out, 'app-saved.html');
  await dl.saveAs(saved);
  await p.waitForFunction(() => /^Saved at/.test(document.querySelector('#v-note').textContent));
  assert.equal(network(), 0, 'no network');
  assert.deepEqual(asked(), ['version.json'], 'with no internet, nothing more');
  assert.ok(await p.isHidden('#start-update'));
  assert.deepEqual(errors(), []);
  await context.close();

  assert.equal(fs.readFileSync(saved, 'utf8').match(ICON).length, 1, 'a saved file keeps the icon');
  const again = await page({ file: saved });
  assert.equal(await again.page.evaluate(() => window.viewer.ready), true);
  assert.match(await again.page.evaluate(() => document.querySelector('link[rel="icon"]').href), /^data:image\/svg\+xml;base64,/);
  assert.ok(await again.page.isHidden('#start'));
  assert.deepEqual((await again.page.evaluate(() => window.viewer.models())).map((m) => [m.key, m.name, m.count]), [['m1', 'sample', 4], ['m2', 'synthetic', 305]]);
  assert.deepEqual(again.asked(), [], 'a saved scene does not look for a newer build');
  assert.deepEqual(again.errors(), []);
  await again.context.close();
});

test('app: an offline copy opened with internet offers a newer build, to save over it; the newest says nothing', async () => {
  const copy = path.join(out, 'PB Viewer.html');
  assert.ok(fs.existsSync(copy), 'made by the test before');
  const own = fs.readFileSync(copy, 'utf8').match(BUILD)[1];
  const hosted = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const until = async (ok, what) => {
    for (const t = Date.now(); !ok(); await new Promise((r) => setTimeout(r, 50))) if (Date.now() - t > 15000) assert.fail(what);
  };
  const quiet = async (v) => {   // it asked for version.json only, and offers nothing
    await v.page.waitForSelector('#start:not([hidden])');
    await until(() => v.asked().length, 'it looks for a newer build');
    await v.page.waitForTimeout(500);
    assert.deepEqual(v.asked(), ['version.json'], 'the page is not fetched');
    assert.ok(await v.page.isHidden('#start-update'));
    assert.deepEqual(v.errors(), []);
    await v.context.close();
  };

  // the site has this build
  await quiet(await page({ file: copy, site: { 'version.json': JSON.stringify({ build: own }), '': hosted } }));

  // the site has a newer one: offered, ready to save as an offline copy of it
  const newer = hosted.replace(BUILD, '<meta name="pb-viewer-build" content="0123456789ab">');
  const site = { 'version.json': JSON.stringify({ build: '0123456789ab' }), '': newer };
  const { page: p, context, errors, network, asked } = await page({ file: copy, site });
  await p.waitForSelector('#start-update:not([hidden])');
  assert.deepEqual(asked(), ['version.json', '']);
  assert.match(await p.textContent('#start-update'), /A newer PB Viewer is out: save the new copy\s+over this file, then open it\./);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#start-update-save')]);
  assert.equal(dl.suggestedFilename(), 'PB Viewer.html', 'this copy\'s name, to save over it');
  const updated = path.join(out, 'PB Viewer (new).html');
  await dl.saveAs(updated);
  await p.waitForFunction(() => /^Saved\. Close this page and open the new copy\.$/.test(document.querySelector('#start-update').textContent));
  assert.equal(network(), 0);
  assert.deepEqual(errors(), []);
  await context.close();
  const text = fs.readFileSync(updated, 'utf8');
  assert.equal(text.match(BUILD)[1], '0123456789ab', 'the newer build');
  assert.ok(!/<(link|script)\b[^>]*\bdata-app\b/.test(text), 'no manifest or worker');
  assert.equal(text.match(/<!--pb-models-here-->/g).length, 1);
  assert.equal(text.match(ICON).length, 1);
  assert.equal(text.match(/<script id="ifc-engine-(js|wasm)"[^>]*>H4sI/g).length, 2);

  // the new copy works, and is the newest
  await quiet(await page({ file: updated, site }));

  // half-way through a deploy (version.json newer than the page): nothing yet
  const early = await page({ file: copy, site: { 'version.json': JSON.stringify({ build: '0123456789ab' }), '': hosted } });
  await early.page.waitForSelector('#start:not([hidden])');
  await until(() => early.asked().length === 2, 'it fetches the page');
  await early.page.waitForTimeout(500);
  assert.ok(await early.page.isHidden('#start-update'));
  assert.deepEqual(early.errors(), []);
  await early.context.close();
});

test('app: hosted, a new deploy shows on the first visit after it, even a minute after the last, and offline keeps the newest', async () => {
  // GitHub Pages: files may be kept 10 minutes (Cache-Control), with an ETag to ask again.
  // Two deploys of this build, told apart by a mark in the page and their cache's name.
  const deploy = (n) => Object.fromEntries(fs.readdirSync(dist).map((f) => {
    let body = fs.readFileSync(path.join(dist, f));
    if (f === 'index.html') body = Buffer.from(body.toString('utf8').replace(/<\/body>\s*<\/html>\s*$/, `<!--deploy ${n}--></body></html>`));
    if (f === 'sw.js') body = Buffer.from(body.toString('utf8').replace(/pb-viewer-[0-9a-f]{12}/, `pb-viewer-00000000000${n}`));
    return [f, body];
  }));
  let live = deploy(1);
  const sockets = new Set();
  const server = http.createServer((req, res) => {
    const name = new URL(req.url, 'http://x').pathname.slice(1) || 'index.html', body = live[name];
    if (!body) { res.writeHead(404); res.end(); return; }
    const etag = `"${crypto.createHash('md5').update(body).digest('hex')}"`;
    const type = { html: 'text/html', js: 'text/javascript', svg: 'image/svg+xml', png: 'image/png' }[name.split('.').pop()] ?? 'application/json';
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag, 'Cache-Control': 'max-age=600' }); res.end(); return; }
    res.writeHead(200, { 'Content-Type': type, ETag: etag, 'Cache-Control': 'max-age=600' });
    res.end(body);
  });
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise((r) => server.listen(0, 'localhost', r));
  const site = `http://localhost:${server.address().port}`;
  const context = await browser.newContext();
  const p = await context.newPage();
  const shows = async (url) => {
    await p.goto(`${site}${url}`);
    return (await p.content()).match(/<!--deploy (\d)-->/)?.[1];
  };
  const cachesAre = async (name) => {   // the new build's worker has taken over (its cache only)
    for (let t = Date.now(); Date.now() - t < 15000; await p.waitForTimeout(100)) {
      if (await p.evaluate(async () => (await caches.keys()).join()) === name) return;
    }
    assert.fail(`caches are not ${name}`);
  };
  try {
    assert.equal(await shows('/'), '1');
    await p.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await cachesAre('pb-viewer-000000000001');
    live = deploy(2);   // deployed a minute later: the browser still keeps deploy 1's files
    assert.equal(await shows('/'), '2', 'the first visit after a deploy shows it');
    await cachesAre('pb-viewer-000000000002');
    server.close();
    for (const s of sockets) s.destroy();   // no network
    assert.equal(await shows('/'), '2', 'offline: the newest page');
    assert.equal(await shows('/index.html'), '2', 'offline: the newest page, also as index.html');
  } finally {
    await context.close();
    server.close();
  }
});
