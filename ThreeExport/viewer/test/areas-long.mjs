// The random tests of Areas (areas-random.mjs), many cases of each, a few minutes in all:   npm run test:areas
//   npm run test:areas -- layers longer            those only
//   npm run test:areas -- longer 500 20000         500 cases from number 20000 on: new ones, for which there is no list; run them on the code before too
//   npm run test:areas -- longer 1 1714            one case, with all that was done in it
//   npm run test:areas -- --list                   all that are wrong now, as areas-known.mjs has them
// It ends with an error when a case is wrong that is not on the list, or is right and still on it. Four processes at a time, without a browser.
import { spawn } from 'node:child_process';
import { RANDOM, runCase, runCases, said } from './areas-random.mjs';
import { ranges } from './areas-known.mjs';

/** How many of each: those the list in areas-known.mjs is for. */
const MANY = { layers: 1200, slotsRound: 500, windows: 400, seam: 200, slots: 3000, openings: 3000, across: 3000, after: 2000, band: 2000, turns: 4000, changed: 300, longer: 4000, along: 4000, alone: 3000, steps: 4000 }, AT_ONCE = 4, PIECE = 250, SHOWN = 2;

const args = process.argv.slice(2);
if (args[0] === '--part') { process.stdout.write(JSON.stringify(await runCases(args[1], Number(args[2]), Number(args[3])))); process.exit(); }

const names = args.filter((a) => a in RANDOM), [count, from = 0] = args.filter((a) => /^\d+$/.test(a)).map(Number), isList = args.includes('--list'), other = args.find((a) => !(a in RANDOM) && !/^\d+$/.test(a) && a !== '--list');
if (other) { console.error(`No test is called ${other}. There are: ${Object.keys(RANDOM).join(', ')}.`); process.exit(1); }
if (count === 1 && names.length === 1) { console.log(said(names[0], from, await runCase(names[0], from))); process.exit(); }

const parts = (names.length ? names : Object.keys(RANDOM)).flatMap((name) => { const all = count ?? MANY[name], size = name === 'slotsRound' || name === 'layers' ? PIECE / 5 : PIECE; return Array.from({ length: Math.ceil(all / size) }, (_, k) => ({ name, from: from + k * size, count: Math.min(size, all - k * size) })); });
const run = (p) => new Promise((done) => {
  const child = spawn(process.execPath, [import.meta.filename, '--part', p.name, p.from, p.count], { stdio: ['ignore', 'pipe', 'inherit'] }), text = [];
  child.stdout.on('data', (d) => text.push(d));
  child.on('close', (code) => { p.out = code === 0 ? JSON.parse(Buffer.concat(text)) : null; done(); });
});
const t0 = Date.now(), left = [...parts];
await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (left.length) await run(left.shift()); }));

let isBad = false;
for (const name of new Set(parts.map((p) => p.name))) {
  const its = parts.filter((p) => p.name === name), stopped = its.filter((p) => !p.out), outs = its.flatMap((p) => p.out ?? []), all = (k) => outs.flatMap((o) => o[k]), sum = (k) => outs.reduce((n, o) => n + o[k], 0), wrong = all('wrong'), right = all('right');
  if (isList) { for (const kind of new Set(all('all').map(([, k]) => k))) console.log(`  ['${name}', '${kind}', ?, '${ranges(all('all').filter(([, k]) => k === kind).map(([i]) => i))}'],`); continue; }
  if (stopped.length || wrong.length || right.length) isBad = true;
  console.log(`${stopped.length || wrong.length || right.length ? '✖' : '✔'} ${name}: ${its.reduce((n, p) => n + p.count, 0)} cases, ${sum('tried')} with something to try; ${sum('known')} known to be wrong${wrong.length ? `, ${wrong.length} more: ${ranges(wrong.map(([i]) => i))}` : ''}${right.length ? `; right now, off the list with them: ${right.map(([i, kind, issue]) => `${i} ${kind} (${issue})`).join(', ')}` : ''}`);
  for (const p of stopped) console.log(`   stopped with an error: from ${p.from}`);
  for (const [, , text] of wrong.slice(0, SHOWN)) console.log(`   ${text}`);
}
console.log(`${((Date.now() - t0) / 60000).toFixed(1)} min`);
process.exitCode = isBad ? 1 : 0;
