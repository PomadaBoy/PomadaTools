// What is known to be wrong today in the tests of Areas (issue 86), each with its issue on GitHub. A repair takes what is right now off the list: the tests
// are red until it does, so that it can't turn wrong again unseen. What is wrong and not on the list is red too: nothing is added to get a test through.
// All that are wrong now, to put here:   node test/areas-table.mjs   and   npm run test:areas -- --list

/** Cells of the table (areas-table.mjs), by name. */
export const WRONG_CELLS = {};

/** Cases of the random tests (areas-random.mjs): the test, what is wrong, the issue, the numbers of the cases. 85: a rectangle or a square that another turn brings on the same corners, and the order of the points does not say which: counted by the smallest turn, as decided, and the card says to look at nearly all of them; 45: two lines from edge to edge that cross beyond the old edge, the wedge behind it goes to one of the Areas beside them, another one after Undo or opened again; the total is right. */
export const WRONG_CASES = [
  ['changed', 'm²', 85, '7 20-21 25 34 51 72 80 84 87 100 119 125 127 159 162-163 179 182 191 193 239 289'],
  ['changed', 'place', 85, '3 5 7 16-17 20-23 25 32 34 36-37 44 51 54 58 61 72 79-80 84 87 96-97 99-100 103 109 112 119 125 127 141 145 150 154 159 162-163 179 182-183 186 191 193 196 211 239 245 248 252-253 255 267 269 277-278 281-282 285 289 292-293 295'],
  ['longer', 'place', 88, '158 1074 1627 3102'],
  ['longer', 'opened again', 45, '204 818 876 2712'],
  ['longer', 'Undo', 45, '204'],
  ['longer', 'too much', 88, '1714 2148 3679'],
];

/** The issue of a cell known to be wrong; null for none. */
export const issueOf = (cell) => Object.keys(WRONG_CELLS).find((issue) => WRONG_CELLS[issue].includes(cell)) ?? null;

const casesIn = (text) => new Set(text.split(' ').flatMap((r) => { const [a, b = a] = r.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, k) => a + k); }));
const rows = WRONG_CASES.map(([name, kind, issue, text]) => ({ name, kind, issue, cases: casesIn(text) }));
/** Whether a case of a random test is known to be wrong in that way. */
export const known = (name, kind, i) => rows.some((r) => r.name === name && r.kind === kind && r.cases.has(i));
/** All that is known to be wrong in a case: [[what, issue]]. */
export const listed = (name, i) => rows.filter((r) => r.name === name && r.cases.has(i)).map((r) => [r.kind, r.issue]);
/** Numbers as the list has them: 0 8-10 14. */
export function ranges(list) {
  const out = [];
  for (const i of [...new Set(list)].sort((a, b) => a - b)) if (out.at(-1)?.[1] === i - 1) out.at(-1)[1] = i; else out.push([i, i]);
  return out.map(([a, b]) => (a === b ? a : `${a}-${b}`)).join(' ');
}
