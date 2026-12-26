// The viewer's tests: npm test, or npm test -- test/units.test.mjs … for some of them.
//
// One browser for all page tests, which run one file after another; the tests that need none run beside them, four files at a
// time. A test may take 1 minute and a file 10. One that takes longer hangs, or the PC does: it is stopped and no other file is
// started, as each would wait as long. What a file wrote is shown when it failed, and is in tests/out/run/<file>.txt either way.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { leftovers, serve } from './browser.mjs';

const TEST = 60000, FILE = 10 * 60000;
const here = import.meta.dirname, logs = path.join(here, '..', '..', 'tests', 'out', 'run');
const asked = process.argv.slice(2);
const files = asked.length ? asked.map((f) => path.resolve(f)) : fs.readdirSync(here).filter((f) => f.endsWith('.test.mjs')).map((f) => path.join(here, f));
const onPage = (f) => /from '\.\/(browser|boxes-page)\.mjs'/.test(fs.readFileSync(f, 'utf8'));
const sum = { tests: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0 }, failed = [], t0 = Date.now();
let ran = 0, hangs = null;   // (the first file that hung)
fs.mkdirSync(logs, { recursive: true });

function run(file, env) {
  return new Promise((done) => {
    const name = path.basename(file, '.test.mjs'), t = Date.now(), parts = [];
    const child = spawn(process.execPath, [`--test-timeout=${TEST}`, '--test-reporter=spec', file], { env: { ...process.env, ...env, NO_COLOR: '1' } });
    const hung = (why) => {
      parts.push(Buffer.from(`\n${why}\n`));
      hangs ??= name;
      child.kill();
      setTimeout(ended, 5000, null);   // (on a PC that is stuck its end may never be told)
    };
    const late = setTimeout(hung, FILE, `Stopped: more than ${FILE / 60000} minutes.`);
    child.stdout.on('data', (d) => {
      parts.push(d);
      const ms = String(d).match(/^\s*✖ .*\((\d+)[\d.]*ms\)/m)?.[1];
      if (ms >= TEST) hung(`Stopped: this test took more than ${TEST / 60000} minute.`);
    });
    child.stderr.on('data', (d) => parts.push(d));
    let over = false;
    child.on('close', ended);
    function ended(code) {
      if (over) return;
      over = true;
      ran++;
      clearTimeout(late);
      const text = String(Buffer.concat(parts)), n = (k) => Number(text.match(new RegExp(`^ℹ ${k} (\\d+)`, 'm'))?.[1] ?? 0);
      fs.writeFileSync(path.join(logs, `${name}.txt`), text);
      for (const k in sum) sum[k] += n(k);
      const ok = code === 0 && n('tests') > 0;
      console.log(`${ok ? '✔' : '✖'} ${name}: ${n('pass')} of ${n('tests')} in ${((Date.now() - t) / 1000).toFixed(0)} s`);
      if (!ok) { failed.push(name); console.log(text.includes('✖ failing tests:') ? text.slice(text.indexOf('✖ failing tests:')) : text.slice(-4000)); }
      done();
    }
  });
}
async function through(list, atOnce, env) {
  const left = [...list];
  await Promise.all(Array.from({ length: atOnce }, async () => { while (left.length && !hangs) await run(left.shift(), env); }));
}

const pages = files.filter(onPage), others = files.filter((f) => !pages.includes(f));
await Promise.all([
  through(others, 4),
  pages.length && (async () => {
    const browser = await serve();
    try { await through(pages, 1, { PB_BROWSER: browser.address }); } finally { if (!hangs) await browser.close(); }   // (else at the end: its close could hang as well)
  })(),
]);
console.log(`${ran} of ${files.length} files in ${((Date.now() - t0) / 60000).toFixed(1)} min: ${Object.entries(sum).map(([k, n]) => `${n} ${k}`).join(', ')}${failed.length ? `. Failed: ${failed.join(', ')}` : ''}`);
if (hangs) {
  console.log(`Stopped: a test in ${hangs} hangs, or the PC does. ${files.length - ran} files were not run.`);
  process.exit(1);   // (which closes the browser)
}
const left = pages.length ? leftovers() : [];
if (left.length) console.log(`Test browsers left behind, still running: process ${left.join(', ')}`);
process.exitCode = failed.length || left.length ? 1 : 0;
