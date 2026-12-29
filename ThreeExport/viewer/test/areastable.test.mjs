// The table of Areas (areas-table.mjs), each cell a test: 7 kinds of Areas on a slab and 4 on a curved wall, against what a newer version changes, at its
// place, moved or turned. The cells that are wrong today are in areas-known.mjs by name, with their issue: a right one that turns wrong is red, and so is a
// wrong one that is right now, until it is off that list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WRONG_CELLS, issueOf } from './areas-known.mjs';
import { CELLS } from './areas-table.mjs';

for (const c of CELLS) {
  const issue = issueOf(c.name);
  test(issue ? `${c.name} (wrong today: issue ${issue})` : c.name, async () => {
    const { wrong, told } = await c.run(), share = `${(100 * wrong).toFixed(1)} % of what is still there has not the Area it had${told ? ', and an Area is not counted' : ''}`;
    if (issue) assert.ok(wrong, `It is right now: take it off the list in areas-known.mjs (issue ${issue})`); else assert.ok(!wrong, share);
  });
}

test('the list of what is wrong names cells of the table, each once', () => {
  const names = Object.values(WRONG_CELLS).flat(), all = CELLS.map((c) => c.name);
  assert.equal(new Set(all).size, 7 * 4 * 7 + 4 * 4 * 6);
  assert.deepEqual(names.filter((n, i) => !all.includes(n) || names.indexOf(n) !== i), []);
});
