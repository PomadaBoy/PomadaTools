// The random tests of Areas (areas-random.mjs), a few cases of each, the same each time. Many more: npm run test:areas (areas-long.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WRONG_CASES } from './areas-known.mjs';
import { LONG, RANDOM, runCases } from './areas-random.mjs';

/** What each does, and how many cases, from the first on. */
const SOME = {
  layers: ['round bodies in layers and pipes, any face, on a Part or not; slots, other heights, other strips: the m² by hand', 40],
  slotsRound: ['Areas on a round column and a curved wall with windows and Zones, then slots, moved or not: place by place', 12],
  windows: ['a curved wall on a Part, windows that come with a newer version: the m² by its cells', 60],
  seam: ['a round column in pieces with other points on the line between them: m² and Perimeter by hand', 30],
  slots: ['a slab, then one or two slots right through it: place by place', 150],
  openings: ['a slab, then openings anywhere: place by place, Undo of all of it', 150],
  across: ['a slab, then openings from wall to wall or as wide as a Zone: place by place, one more step and Undo', 120],
  after: ['a strip or a shape cut in two by an opening, then steps with it: every m² once, the kg, Undo, opened again', 60],
  band: ['a band from edge to edge, the slab longer, wider, with openings across it: each place and the m² by hand', 80],
  turns: ['a slab turned between steps and versions, beside a twin that never turns', 80],
  changed: ['a slab turned and changed in one version, beside a twin that is not turned', 40],
  longer: ['a slab longer at any edge, as on one that was so long from the start', 60],
  along: ['a slab, walls and Zones moved between steps, beside a twin that stays', 80],
  alone: ['only the slab moved, or longer too: place by place, back again, moved by hand, Undo of all of it', 120],
  steps: ['the slab stays, the walls on it move or go, beside a twin that stood elsewhere from the start', 100],
};

for (const [name, [what, count]] of Object.entries(SOME)) test(`${name}: ${what}`, async () => {
  const { tried, wrong, right } = await runCases(name, 0, count);
  assert.deepEqual(wrong.map(([i, kind]) => `${i} ${kind}`), [], `wrong, and not on the list in areas-known.mjs:\n${wrong.slice(0, 3).map(([, , text]) => text).join('\n')}\n`);
  assert.deepEqual(right.map(([i, kind, issue]) => `${i} ${kind} (issue ${issue})`), [], 'right now: take them off the list in areas-known.mjs\n');
  assert.ok(tried > count / 2, `only ${tried} of ${count} cases had something to try`);
});

test('each random test has its short run and its long one; the list of what is wrong has only cases that the long run looks at', () => {
  assert.deepEqual([Object.keys(SOME), Object.keys(LONG)], [Object.keys(RANDOM), Object.keys(RANDOM)]);
  for (const [name, kind, issue, cases] of WRONG_CASES) assert.ok(name in RANDOM && Number.isInteger(issue) && cases.split(/[ -]/).every((i) => Number(i) < LONG[name]), `${name}, ${kind}`);
});
