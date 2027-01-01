// The rules in src/areascene.js that say which halves and pieces are an Area's after a newer version (issue 86), those in src/displacement.js for how its element went, and those in src/facecut.js for which shapes go on to the edge, each broken in a copy of the code to see
// that a test of Areas notices (not the random ones: each needs an example of its own). About 8 minutes:   node test/areas-rules.mjs [a part of a rule's name]
// The copy is in tests/out/rules. When the code of a rule changes, its text here has to change too: it says so.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** What each is, its text in the code, and what is there without it. (Of one more, "free(k)" for the most of a piece in _pick, no test can notice: it is always true there. Issue 45.) */
const RULES = [
  ['curved, on a Part: with no slot what is new is no one\'s', 'if (!isBeside) return mine;', 'if (!isBeside) return [...mine, ...more];'],
  ['curved, on a Part: a side that was more no one\'s', ' || m2(\'its\') >= m2(\'not\');', ' || true;'],
  ['curved, on a Part: all of the side it is on', ' ?? all.find(([b, u]) => sideIn(ofSides(b, u), k)))', ')'],
  ['curved, on a Part: not what another has of the side', '(all.find(([b, u]) => half(b, u) === k) ?? all.find(([b, u]) => ofSides(b, u).includes(k)) ?? ', '('],
  ['curved, on a Part: every point kept where two are on a side', '(isSaid(known, k) && !all.some(([b, u]) => b !== a && sideIn(ofSides(b, u), k)))', 'isSaid(known, k)'],
  ['curved, on a Part: a point on each half of the Element\'s face', '(isSaid(known, k) && !all', '(sideIn(known, k) && !all'],
  ['curved, on a Part: back in a version it was in', 'this._hadIn.get(a.id)?.get(this._versionOf(e)) : null', 'null : null'],
  ['curved, on a Part: back in it with its own point on another side', 'm._alsoNow ? [m._own, ...m._alsoNow] : []', 'm._alsoNow ?? []'],
  ['curved, on a Part: one that goes on past the Element\'s face stays', 'isMore = isPast && found.every((x) => x.lot === found[0].lot)', 'isMore = false'],
  ['curved, on a Part: a flat one that goes on past more than the side there stays', 'if (face.flat && !host.face.halves && isPast && (mine < 0', 'if (false && (mine < 0'],
  ['curved: back in a shape it was in', 'if (!links && this._back.get(a) === e.meshes) return [];', ''],
  ['curved half: beside, not in front (layers)', 'if ([{ face: own, curve: mine }, ...halves].every((y) => isBeside(x, y))) halves.push(x);', 'halves.push(x);'],
  ['curved half: bulges the same way', 'x.isIt = mine.way * x.curve.way >= 0 && (', 'x.isIt = ('],
  ['curved half: evenly far', '&& isEven(at, mine) && isEven(its, x.curve) && x.off <', '&& x.off <'],
  ['curved half: as far off as own', '&& x.off < Math.abs(mine.sag - x.curve.sag) + FRONT)', ')'],
  ['curved half: another Area has it', 'const others = face.halves.map((_, k) => k).filter((k) => k !== i), free = others.filter((k) => !isOthers(k));', 'const others = face.halves.map((_, k) => k).filter((k) => k !== i), free = others;'],
  ['facing lots: only the nearest', 'return !isOnOne(a, b) && isNearest(a, b) && isNearest(b, a) &&', 'return !isOnOne(a, b) &&'],
  ['facing lots: no other Zone between', '&& Array.from({ length: STEPS }, (_, i) => (i + 0.5) / STEPS).every((t) => zoneAt(p.map((v, i) => v + t * (q[i] - v))) === zone); };', '; };'],
  ['flat half: mostly in what it was', '> Math.max(LEAST, other.area / 2));', '> LEAST);'],
  ['flat: one all round another (hole)', 'if (!in_.length) return;', 'return;'],
  ['pieces besides: another Area has it', 'const free = some.filter((k) => !isOthers(k));', 'const free = some;'],
  ['pieces besides: more of it than of others', '(its.get(k) > LEAST && its.get(k) >= not.get(k)) || has(k)), near', '(its.get(k) > LEAST) || has(k)), near'],
  ['pieces besides: new pieces between', 'return more.length && near.every((k) => mine.includes(k) || more.includes(k)) ? free.filter((k) => mine.includes(k) || more.includes(k)) : mine;', 'return mine;'],
  ['pick: half of the piece at least', 'over > (full ? LEAST : x.area / 2)', 'over > LEAST'],
  ['where: Element left its Zone', 'if (!were?.went || !on.part) return null;', 'return null;'],
  ['follow: lines alike after rounding', 'if (its.includes(kept.cut)) continue;', 'continue;'],
  ['turn: order of points first', 'if (any && isPut(any, a.points, b.points)) return answer(any, a, b);', ''],
  ['turn: the smallest one', 'turns.sort((a, b) => Math.abs(a) - Math.abs(b) || b - a)', 'turns.sort((a, b) => Math.abs(b) - Math.abs(a))'],
  ['turned and changed: not turned, where that does it as well', 'const best = !isStill && by.get(top)', 'const best = by.get(top)'],
  ['turned and changed: by the order of the points where that is clear', 'by.get(top) > by.get(clearest(first)) + CLEAR ? top : clearest(first)', 'false ? top : clearest(first)'],
  ['turned and changed: the smallest turn, where the order is not clear', 'by.get(top) > by.get(clearest(first)) + CLEAR ? top', 'true ? top'],
  ['turned and changed: a slab longer and wider is not one turned by 90 degrees', 'if (l * w >= 0 || Math.min(', 'if (false && Math.min('],
  ['turned and changed: where few corners say so, all of it lies so', '(ways[i].many < MOSTLY * base && !liesSo(ways[i]))', 'false'],
  ['turned and changed: the corners of the outline count twice', 'const count = (w) => w.many + w.outer,', 'const count = (w) => w.many,'],
  ['turned and changed: one with equal sides lies in as many ways', 'x.size <= least * 1.001', 'x.size === all[0].size && x === all[0]'],
  ['turned and changed: how it was turned has to be clear', ' || (!isStill && leadOver(others.filter((w) => (w.turn - Math.PI / 2) * wide < 4 * TURNED)) < SURE)', ''],
  ['turned and changed: a smallest turn is not doubted for one nearly back to front', 'isSmallest ? CLEAR : SURE', 'SURE'],
  ['turned and longer: with the end that moved least, not the one with more corners', '(y.far < x.far - TURNED ? y : x), best)', '(y.far < -1 ? y : x), best)'],
  ['turned and longer: an end counts that has few of the corners', ', ...withAnEnd(p, q, best, here[0], tried)]', ']'],
  ['turned and longer: all corners of an end are to be where they were turned to', 'ends.every((e) => e.at.every((i) => way.its[i] >= 0))', 'true'],
  ['turned and longer: a side on steps goes with the end that has it', 'by: found.length && !isElse && !on(here)', 'by: false'],
  ['turned and changed: all pairs of corners, where they are few', '(every <= FEW && every * q.length * busiest <= 2 * TRIED)', 'false'],
  ['turned and changed: a thin one may be turned and go next to nowhere', ' && ways[i].turn < LITTLE)', ')'],
  ['turned and changed: next to nothing is no turn', ' || (ways[i].many < ALL * base && ways[i].turn * wide < LITTLE && ways[i].turn < LITTLE)', ''],
  ['turned and changed: no turn is always tried', 'for (const { move } of stills) said.unshift({ t: 0, move, n: Infinity });', 'stills.length = 0;'],
  ['turned and changed: by the corners there are, where openings were closed', 'base = Math.min(p.length, q.length)', 'base = p.length'],
  ['turned and changed: point by point, where it has as many', '(w === pointwise ? 1 : 0)', '0'],
  ['turned and longer: a face as far along is looked for the way it faces now', 'n: way(a.n) }] : []', 'n: a.n }] : []'],
  ['turned and changed: in the very same box only where its corners clearly say so', 'if (!(how?.isTurned && how.share >= NEARLY && how.order >= KEPT)) {', 'if (!how?.isTurned) {'],
  ['turned, and neither end as it was: a shape on it is to be looked at', ' || (isAtNoEnd && a.cut)', ''],
  ['turned and changed: with the end that moved least', '.sort((x, y) => x.far - y.far)', '.sort((x, y) => y.far - x.far)'],
  ['turned and changed: a round further along itself is not another turn', 'x.its.every((i) => i < 0 || onto.has(i))', 'true'],
  ['moved and longer: by its ends, where not all corners say something else', 'how.share >= ALL &&', 'how.share >= MOSTLY &&'],
  ['moved and longer: by the corners where its ends say something none of them does', '(how && how.share >= ALL && !how.agrees(farOf(last.box, box)))', 'false'],
  ['to be looked at: not the whole of a top', 'if (a.cut || Math.abs(a.n[2]) < 0.999) this.toLook.add(a.id);', 'this.toLook.add(a.id);'],
  ['longer: the end that went less', '(Math.abs(a) < Math.abs(b) ? a : b) : 0;', 'a : 0;'],
  ['longer: a face on an end goes with it', 'return end ? to[end][k] - { min, max }[end][k] - far[k] : 0; };', 'return 0; };'],
  ['goes on to the edge: back as drawn', 'if (was.ends.every(([i, k, far]) => at[i]?.[k] != null && at[i][k] <= far + SAME))', 'if (false)'],
  ['goes on to the edge: an Area on a Part gets the end of a shape that went on', 'if (this._besideEnds(store, laid))', 'if (false)'],
  ['goes on to the edge: shapes end to end', 'if (at.get(s).some((e) => e.has.length && dot2(x.n, e.n) < -0.5))', 'if (false)'],
  ['goes on to the edge: between two parts', 'if (run.length && !run.some((x) => x.isHeld) && isApart(partAt(last.e.q), partAt(e.q)))', 'if (false)'],
  ['goes on to the edge: not where the same part is on both sides', ' && isApart(partAt(last.e.q), partAt(e.q)))', ')'],
  ['goes on to the edge: a line that ends there does it', '!run.some((x) => x.isHeld) && ', ''],
  ['goes on to the edge: a line drawn past it too', 'u * v < 0 ? [r + ', 'false ? [r + '],
  ['goes on to the edge: a whole end, not a long side at an angle', 'for (const x of whole.length ? whole : list)', 'for (const x of list)'],
  ['goes on to the edge: only what Elements leave ends the part, not what other Areas have', 'if (!m.by) return m.whole;', 'return m.base;'],
  ['goes on to the edge: Cut by elements, not what other Areas have either', 'const { parts } = this._cutBy({ x: m.on, c: m._c, face: m.whole, side: m.side }, this._from.store.near, [])', 'if (m.base) return m.base; const parts = []'],
  ['goes on to the edge: two parts of a Part', 'if (a.part != null && m.whole.flat) {', 'if (false) {'],
  ['goes on to the edge: only whole ends, no corner', 'y.i < sidesOf(x).length && go[k]', 'go[k]'],
  ['goes on to the edge: shapes that touch in a point hang together', 'gaps ? ends(a, b) || ends(b, a) : ', ''],
  ['goes on to the edge: shapes at one opening hang together', "hangs = togetherIn(shapes, base.gaps ?? []);", 'hangs = togetherIn(shapes, []);'],
  ['goes on to the edge: in a sharp corner', ' && !isOut(face, q) ? [{', ' ? [{'],
  ['a shape covered all over is not the face round it', 'isRound = (x) => inShape(', 'isRound = (x) => false && inShape('],
  ['a point of two bodies\' faces in one plane: one that finds this face', 'isIts(part.at)) return at(part.at);', 'true) return at(part.at);'],
  ['goes on to the edge: what went on in a version goes no farther when that comes again', 'if (was && was.version === version)', 'if (false)'],
  ['goes on to the edge: a sliver is nothing to look at closer', 't - at[k] > CRACK && isOn(', 'isOn('],
  ['goes on to the edge: a strip with only a little on the Part', 'return some.length ? some : all;', 'return all;'],
  ['who has it: one with nothing left divides none', 'if (none.has(a)) continue;', ''],
  ['who has it: rank (lines before parts)', 'rank: by ? (cut ? 2 : 3) : cut ? 1 : 0,', 'rank: 0,'],
  ['a hair beside a triangle (56)', '>= -HAIR * Math.hypot(b[0] - a[0], b[1] - a[1]);', '>= 0;'],
];

const viewer = path.join(import.meta.dirname, '..'), copy = path.join(viewer, '..', 'tests', 'out', 'rules');
const name = process.argv[2] ?? '';
/** The code the rules are in, by file. */
const code = new Map(['areascene.js', 'displacement.js', 'facecut.js'].map((f) => [f, fs.readFileSync(path.join(viewer, 'src', f), 'utf8').replaceAll('\r\n', '\n')])), put = (f, text) => fs.writeFileSync(path.join(copy, 'src', f), text);
const files = ['displacement', 'arearules', 'areastable', 'areas', 'areaby', 'areafix', 'areaover', 'areazones', 'fullface', 'movedareas', 'slot', 'roundslot', 'roundparts', 'shapesstay', 'turnedchanged', 'shapecorners', 'ownbodies'].map((f) => `test/${f}.test.mjs`);
for (const dir of ['src', 'test']) { fs.rmSync(path.join(copy, dir), { recursive: true, force: true }); fs.cpSync(path.join(viewer, dir), path.join(copy, dir), { recursive: true }); }
fs.copyFileSync(path.join(viewer, 'package.json'), path.join(copy, 'package.json'));
if (!fs.existsSync(path.join(copy, 'node_modules'))) fs.symlinkSync(fs.realpathSync(path.join(viewer, 'node_modules')), path.join(copy, 'node_modules'), 'junction');

const run = () => { const { stdout } = spawnSync(process.execPath, ['--test', '--test-concurrency=4', '--test-reporter=tap', ...files], { cwd: copy, encoding: 'utf8', maxBuffer: 1 << 28 }); return [...stdout.matchAll(/^ *not ok \d+ - (.*)$/gm)].map((m) => m[1]).filter((t) => !t.endsWith('.test.mjs')); };
for (const [f, text] of code) put(f, text);
const red = run();
let isBad = red.length > 0;
if (isBad) console.log(`The code as it is has ${red.length} red: ${red.slice(0, 3).join('; ')}`);
else for (const [rule, text, without] of RULES.filter(([r]) => r.includes(name))) {
  const times = [...code].flatMap(([f, src]) => Array(src.split(text).length - 1).fill(f)), [f] = times;
  if (times.length !== 1) { isBad = true; console.log(`?  ${rule}: its text is ${times.length} times in ${[...code.keys()].join(' and ')}`); continue; }
  put(f, code.get(f).replace(text, () => without));
  const noticed = run();
  put(f, code.get(f));
  if (!noticed.length) isBad = true;
  console.log(noticed.length ? `✔  ${rule}: ${noticed.length} red, as "${noticed[0]}"` : `✖  ${rule}: no test notices`);
}
process.exitCode = isBad ? 1 : 0;
