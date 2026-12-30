// Builds the viewer template that the C# exporter embeds as a resource.
//
//   node build.mjs            -> ../src/RevitThreeExport/Resources/viewer.html
//   node build.mjs out.html   -> somewhere else
//
// The template is one HTML file: CSS, three.js and the viewer bundled in. Two
// placeholders are left for HtmlPackager to fill at export time:
//   __TITLE__         document name (HTML-escaped), twice
//   __MODEL_BASE64__  gzipped .glb as base64, inside <script id="model-glb">
// The IFC engine (src/ifc/worker.js bundled with web-ifc, and web-ifc's wasm) goes in too,
// gzip + base64 in two elements, so every page can open IFC files with no internet; and the
// drawing engine (src/dwg/worker.js bundled with acad-ts, MIT), for .dwg and .dxf files.
//
// It also builds PB Viewer, the same page with no model, as a web app: dist/pb-viewer/
// (index.html, its manifest, an offline service worker, icons from app/, licence notices),
// what the pb-viewer repository publishes.
import fs from 'node:fs';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { LOWWIDE, PHONE, SIDEWAYS, SMALL, WIDE } from './src/screens.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(process.argv[2] ??
  path.join(here, '..', 'src', 'RevitThreeExport', 'Resources', 'viewer.html'));

// line ends as LF whatever the checkout has, so a build is the same bytes on any machine
const template = fs.readFileSync(path.join(here, 'src', 'template.html'), 'utf8').replace(/\r\n/g, '\n')
  .replace(/@media --(phone|sideways|lowwide|small|wide)\b/g, (_, name) => `@media ${{ phone: PHONE, sideways: SIDEWAYS, lowwide: LOWWIDE, small: SMALL, wide: WIDE }[name]}`);
if (/@media --/.test(template)) throw new Error('a layout in template.html that src/screens.js does not have');
// bundled libraries whose sources carry no licence comment: their MIT notice goes at the end
const NOTICES = ['three-mesh-bvh', 'meshoptimizer'];
const notices = NOTICES.map((pkg) => {
  const dir = path.join(here, 'node_modules', pkg);
  const { version } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const file = ['LICENSE', 'LICENSE.md'].map((n) => path.join(dir, n)).find((p) => fs.existsSync(p));
  const text = fs.readFileSync(file, 'utf8').trim().replace(/\*\//g, '* /');
  return `/*! ${pkg} ${version}\n${text}\n*/`;
}).join('\n');
// earcut (Mapbox, ISC) has no package here: three.js carries a copy of it (it cuts polygons into
// triangles: a zone's sketch, a 3D solid's faces), and its licence text is kept in licences/.
// three's copy names its version; a three that changes it fails here, so the licence is looked at
// again
const earcutVersion = /copy of mapbox\/earcut version ([\d.]+)/.exec(
  fs.readFileSync(path.join(here, 'node_modules', 'three', 'src', 'extras', 'lib', 'earcut.js'), 'utf8'))?.[1];
if (earcutVersion !== '3.0.2') throw new Error(`three's earcut is ${earcutVersion}, not 3.0.2: check its licence (licences/earcut-LICENSE.txt)`);
const earcutLicence = fs.readFileSync(path.join(here, 'licences', 'earcut-LICENSE.txt'), 'utf8').replace(/\r\n/g, '\n').trim();
const earcutNotice = `/*! earcut ${earcutVersion} (mapbox/earcut, the copy inside three.js), used unchanged:\n${earcutLicence.replace(/\*\//g, '* /')}\n*/`;
// the clash check's worker travels in the page's own script, as text (src/clashrun.js)
const clashWorker = await esbuild.build({
  entryPoints: [path.join(here, 'src', 'clashworker.js')], bundle: true, minify: true, platform: 'browser',
  target: 'es2020', write: false, logLevel: 'error', format: 'iife',
});
const r = await esbuild.build({
  entryPoints: [path.join(here, 'src', 'viewer.js')], bundle: true, minify: true,
  define: { CLASH_WORKER: JSON.stringify(clashWorker.outputFiles[0].text) },
  target: 'es2020', write: false, legalComments: 'eof', logLevel: 'warning', format: 'iife',
  footer: { js: `${notices}\n${earcutNotice}` },
});
// an inlined script must not contain "</script"
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

// the IFC engine: web-ifc is MPL-2.0; its notice and where its source is go with it
const ifcDir = path.join(here, 'node_modules', 'web-ifc');
const ifcVersion = JSON.parse(fs.readFileSync(path.join(ifcDir, 'package.json'), 'utf8')).version;
const ifcNotice = `/*! web-ifc ${ifcVersion}, Mozilla Public License 2.0 (MPL-2.0), https://mozilla.org/MPL/2.0/\n` +
  `   Source code: https://github.com/ThatOpen/engine_web-ifc (npm: web-ifc@${ifcVersion}), used unchanged. */`;
const worker = await esbuild.build({
  entryPoints: [path.join(here, 'src', 'ifc', 'worker.js')], bundle: true, minify: true, platform: 'browser',
  target: 'es2020', write: false, logLevel: 'error', format: 'iife', legalComments: 'eof', banner: { js: ifcNotice },
});
const packed = (bytes) => {
  const gz = zlib.gzipSync(bytes, { level: 9 });
  gz[9] = 255;   // the header's OS byte ("unknown"), so a build is the same bytes on any machine
  return gz.toString('base64');
};
// the drawing engine: acad-ts is MIT; its licence goes with it, inside and next to the tag
const acadDir = path.join(here, 'node_modules', '@node-projects', 'acad-ts');
const acadVersion = JSON.parse(fs.readFileSync(path.join(acadDir, 'package.json'), 'utf8')).version;
const acadLicence = fs.readFileSync(path.join(acadDir, 'LICENSE'), 'utf8').replace(/\r\n/g, '\n').trim();
const acadCopyright = acadLicence.split('\n').filter((l) => /^Copyright/i.test(l)).join(', ');
const dwgNotice = `/*! @node-projects/acad-ts ${acadVersion} (a TypeScript port of ACadSharp), used unchanged:\n${acadLicence.replace(/\*\//g, '* /')}\n` +
  `\nAlso inside, for 3D solids' faces: three.js's Earcut (MIT, the three.js authors; its licence is in THIRD-PARTY-NOTICES.txt)\n` +
  `and the copy of earcut ${earcutVersion} (mapbox/earcut) it wraps, used unchanged:\n${earcutLicence.replace(/\*\//g, '* /')}\n*/`;
const dwgWorker = await esbuild.build({
  entryPoints: [path.join(here, 'src', 'dwg', 'worker.js')], bundle: true, minify: true, platform: 'browser',
  // acad-ts maps DXF and DWG properties by its classes' names: minified away, every point reads as 0, 0, 0
  keepNames: true,
  target: 'es2020', write: false, logLevel: 'error', format: 'iife', legalComments: 'eof', banner: { js: dwgNotice },
});
// the notice also in plain text next to the tags: inside them it is gzipped, unreadable
const engineTags =
  `<!-- IFC engine below: ${ifcNotice.replace(/^\/\*!\s*|\s*\*\/$/g, '').replace(/\s+/g, ' ')} -->\n` +
  `<script id="ifc-engine-js" type="application/octet-stream" data-encoding="gzip-base64">${packed(Buffer.from(worker.outputFiles[0].contents))}</script>\n` +
  `<script id="ifc-engine-wasm" type="application/octet-stream" data-encoding="gzip-base64">${packed(fs.readFileSync(path.join(ifcDir, 'web-ifc.wasm')))}</script>\n` +
  `<!-- Drawing engine below: @node-projects/acad-ts ${acadVersion}, MIT licence (${acadCopyright}); its full text is inside it and in THIRD-PARTY-NOTICES.txt. With three.js's Earcut (MIT) and Mapbox's earcut ${earcutVersion} (ISC licence, its text inside it too) -->\n` +
  `<script id="dwg-engine-js" type="application/octet-stream" data-encoding="gzip-base64">${packed(Buffer.from(dwgWorker.outputFiles[0].contents))}</script>`;

const modelTag = '<script id="model-glb" type="application/octet-stream" data-encoding="gzip-base64">' +
  '__MODEL_BASE64__</script>';
// the PB icon inside the page, so the tab shows it in exports, saved files and the offline copy too
const iconSvg = fs.readFileSync(path.join(here, 'app', 'icon.svg'), 'utf8').replace(/\r\n/g, '\n').trim();
const favicon = `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${Buffer.from(iconSvg).toString('base64')}">`;
const html = '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n' +
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' + favicon + '\n</head>\n<body>\n' +
  template.replace('__MODEL_TAG__', () => modelTag).replace('__IFC_ENGINE__', () => engineTags)
    .replace('__APP_TAGS__', () => `<script>${js}</script>`) +
  '\n</body>\n</html>\n';

const count = (s) => html.split(s).length - 1;
if (count('__TITLE__') !== 2) throw new Error(`expected 2 __TITLE__ placeholders, found ${count('__TITLE__')}`);
if (count('__MODEL_BASE64__') !== 1) throw new Error('expected 1 __MODEL_BASE64__ placeholder');
if (count('id="ifc-engine-js"') !== 1 || count('id="ifc-engine-wasm"') !== 1) throw new Error('the IFC engine is missing');
if (count('id="dwg-engine-js"') !== 1) throw new Error('the drawing engine is missing');
if (!dwgWorker.outputFiles[0].text.startsWith('/*! @node-projects/acad-ts')) throw new Error('acad-ts licence notice missing');
if (!worker.outputFiles[0].text.startsWith('/*! web-ifc')) throw new Error('web-ifc licence notice missing');
if (!/three\.js authors/i.test(js) && !/@license/.test(js)) throw new Error('three.js licence comment missing');
for (const pkg of NOTICES) if (!js.includes(`/*! ${pkg} `)) throw new Error(`${pkg} licence notice missing`);
if (!js.includes('/*! earcut ') || !dwgWorker.outputFiles[0].text.includes('mapbox/earcut')) throw new Error('earcut licence notice missing');

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, html);

// ---------- PB Viewer: the page with no model, as a web app ----------
const appDir = path.join(here, 'dist', 'pb-viewer');
const appHead = [
  '<link data-app rel="manifest" href="manifest.webmanifest">',
  favicon,
  '<link data-app rel="apple-touch-icon" href="icon-180.png">',
  '<meta name="theme-color" content="#1f6feb">',
  '<meta name="description" content="IFC files and Revit exports in one 3D scene, in the browser, offline.">',
  // this build's name, kept by the offline copy: opened with internet, the copy compares it with
  // the site's version.json and offers the newer page
  '<meta name="pb-viewer-build" content="__BUILD__">',
  // the offline worker, on the hosted app only (a saved copy is a file: it needs none)
  "<script data-app>if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js');</script>",
].join('\n');
const unnamed = '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n' +
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' + appHead + '\n</head>\n<body>\n' +
  template.replace('__MODEL_TAG__', () => '<!--pb-models-here-->').replace('__IFC_ENGINE__', () => engineTags)
    .replace('__APP_TAGS__', () => `<script>${js}</script>`).replaceAll('__TITLE__', 'PB Viewer') +
  '\n</body>\n</html>\n';
const build = crypto.createHash('sha256').update(unnamed).digest('hex').slice(0, 12);
const appHtml = unnamed.replace('__BUILD__', build);
if (appHtml.includes('__MODEL_BASE64__') || !appHtml.includes('<!--pb-models-here-->')) throw new Error('the app page has a model placeholder');
const buildMeta = /<meta name="pb-viewer-build" content="[0-9a-f]{12}">/g;
if (appHtml.match(buildMeta)?.length !== 1 || buildMeta.test(html)) throw new Error('the build name is missing, or in the export page');
fs.rmSync(appDir, { recursive: true, force: true });
fs.mkdirSync(appDir, { recursive: true });
fs.writeFileSync(path.join(appDir, 'index.html'), appHtml);
fs.writeFileSync(path.join(appDir, 'version.json'), `${JSON.stringify({ build })}\n`);
const version = crypto.createHash('sha256').update(appHtml).update(fs.readFileSync(path.join(here, 'app', 'sw.js'))).digest('hex').slice(0, 12);
for (const f of fs.readdirSync(path.join(here, 'app'))) {
  const from = path.join(here, 'app', f);
  if (f === 'sw.js') fs.writeFileSync(path.join(appDir, f), fs.readFileSync(from, 'utf8').replace('__VERSION__', version));
  else fs.copyFileSync(from, path.join(appDir, f));
}
// the licences of what the page carries
const licence = (pkg, note = '') => {
  const dir = path.join(here, 'node_modules', pkg);
  const { version: v, license } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt'].map((n) => path.join(dir, n)).find((p) => fs.existsSync(p));
  return `${'='.repeat(72)}\n${pkg} ${v} (${license})${note}\n${'='.repeat(72)}\n\n${fs.readFileSync(file, 'utf8').trim()}\n`;
};
fs.writeFileSync(path.join(appDir, 'THIRD-PARTY-NOTICES.txt'), [
  'PB Viewer carries these libraries inside index.html.\n',
  licence('three'), licence('three-mesh-bvh'), licence('meshoptimizer'),
  licence('web-ifc', `\nUsed unchanged. Source code: https://github.com/ThatOpen/engine_web-ifc (npm: web-ifc@${ifcVersion}).`),
  licence('@node-projects/acad-ts', '\nUsed unchanged: reads .dwg and .dxf files. A TypeScript port of ACadSharp (MIT).'),
  `${'='.repeat(72)}\nearcut ${earcutVersion} (ISC)\nThe copy of mapbox/earcut inside three.js, used unchanged: cuts polygons into triangles.\n` +
  `Source code: https://github.com/mapbox/earcut\n${'='.repeat(72)}\n\n${earcutLicence}\n`,
].join('\n'));
const three = JSON.parse(fs.readFileSync(path.join(here, 'node_modules', 'three', 'package.json'), 'utf8')).version;
const dwgTag = engineTags.slice(engineTags.indexOf('<!-- Drawing engine'));
console.log(`${path.relative(process.cwd(), outFile)}: ${(html.length / 1024).toFixed(0)} KB ` +
  `(IFC engine ${((engineTags.length - dwgTag.length) / 1024).toFixed(0)} KB, drawing engine ${(dwgTag.length / 1024).toFixed(0)} KB), ` +
  `three ${three}, web-ifc ${ifcVersion}, acad-ts ${acadVersion}`);
console.log(`${path.relative(process.cwd(), appDir)}: ${fs.readdirSync(appDir).join(', ')} (build ${build}, worker cache ${version})`);
