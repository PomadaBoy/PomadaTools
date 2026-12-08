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
// gzip + base64 in two elements, so every page can open IFC files with no internet.
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(process.argv[2] ??
  path.join(here, '..', 'src', 'RevitThreeExport', 'Resources', 'viewer.html'));

const template = fs.readFileSync(path.join(here, 'src', 'template.html'), 'utf8');
// bundled libraries whose sources carry no licence comment: their MIT notice goes at the end
const NOTICES = ['three-mesh-bvh', 'meshoptimizer'];
const notices = NOTICES.map((pkg) => {
  const dir = path.join(here, 'node_modules', pkg);
  const { version } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const file = ['LICENSE', 'LICENSE.md'].map((n) => path.join(dir, n)).find((p) => fs.existsSync(p));
  const text = fs.readFileSync(file, 'utf8').trim().replace(/\*\//g, '* /');
  return `/*! ${pkg} ${version}\n${text}\n*/`;
}).join('\n');
const r = await esbuild.build({
  entryPoints: [path.join(here, 'src', 'viewer.js')], bundle: true, minify: true,
  target: 'es2020', write: false, legalComments: 'eof', logLevel: 'warning', format: 'iife',
  footer: { js: notices },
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
const packed = (bytes) => zlib.gzipSync(bytes, { level: 9 }).toString('base64');
// the notice also in plain text next to the tags: inside them it is gzipped, unreadable
const engineTags =
  `<!-- IFC engine below: ${ifcNotice.replace(/^\/\*!\s*|\s*\*\/$/g, '').replace(/\s+/g, ' ')} -->\n` +
  `<script id="ifc-engine-js" type="application/octet-stream" data-encoding="gzip-base64">${packed(Buffer.from(worker.outputFiles[0].contents))}</script>\n` +
  `<script id="ifc-engine-wasm" type="application/octet-stream" data-encoding="gzip-base64">${packed(fs.readFileSync(path.join(ifcDir, 'web-ifc.wasm')))}</script>`;

const modelTag = '<script id="model-glb" type="application/octet-stream" data-encoding="gzip-base64">' +
  '__MODEL_BASE64__</script>';
const html = '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n' +
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n</head>\n<body>\n' +
  template.replace('__MODEL_TAG__', () => modelTag).replace('__IFC_ENGINE__', () => engineTags)
    .replace('__APP_TAGS__', () => `<script>${js}</script>`) +
  '\n</body>\n</html>\n';

const count = (s) => html.split(s).length - 1;
if (count('__TITLE__') !== 2) throw new Error(`expected 2 __TITLE__ placeholders, found ${count('__TITLE__')}`);
if (count('__MODEL_BASE64__') !== 1) throw new Error('expected 1 __MODEL_BASE64__ placeholder');
if (count('id="ifc-engine-js"') !== 1 || count('id="ifc-engine-wasm"') !== 1) throw new Error('the IFC engine is missing');
if (!worker.outputFiles[0].text.startsWith('/*! web-ifc')) throw new Error('web-ifc licence notice missing');
if (!/three\.js authors/i.test(js) && !/@license/.test(js)) throw new Error('three.js licence comment missing');
for (const pkg of NOTICES) if (!js.includes(`/*! ${pkg} `)) throw new Error(`${pkg} licence notice missing`);

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, html);
const three = JSON.parse(fs.readFileSync(path.join(here, 'node_modules', 'three', 'package.json'), 'utf8')).version;
console.log(`${path.relative(process.cwd(), outFile)}: ${(html.length / 1024).toFixed(0)} KB ` +
  `(IFC engine ${(engineTags.length / 1024).toFixed(0)} KB), three ${three}, web-ifc ${ifcVersion}`);
