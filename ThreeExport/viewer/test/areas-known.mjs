// What is known to be wrong today in the tests of Areas (issue 86), each with its issue on GitHub. A repair takes what is right now off the list: the tests
// are red until it does, so that it can't turn wrong again unseen. What is wrong and not on the list is red too: nothing is added to get a test through.
// All that are wrong now, to put here:   node test/areas-table.mjs   and   npm run test:areas -- --list

/** Cells of the table (areas-table.mjs), by name. */
export const WRONG_CELLS = {
  84: [   // a window as high as the Zone, on a Part of a curved wall: only one side of it; turned by 90° also 85
    'curved, on a Part, at its place: opening right across',
    'curved, on a Part, moved: opening right across',
    'curved, on a Part, turned 20°: opening right across',
    'curved, on a Part, turned 90°: opening right across',
  ],
  85: [   // moved or turned, and changed, in one version
    'flat, whole face, turned 90°: slot right through',
    'flat, whole face, turned 90°: longer + slot',
    'flat, cut by elements, turned 90°: slot right through',
    'flat, cut by elements, turned 90°: longer + slot',
    'flat, strip between lines, turned 20°: small opening',
    'flat, strip between lines, turned 20°: opening right across',
    'flat, strip between lines, turned 20°: slot right through',
    'flat, strip between lines, turned 20°: longer',
    'flat, strip between lines, turned 20°: longer + opening',
    'flat, strip between lines, turned 20°: longer + slot',
    'flat, strip between lines, turned 90°: small opening',
    'flat, strip between lines, turned 90°: opening right across',
    'flat, strip between lines, turned 90°: slot right through',
    'flat, strip between lines, turned 90°: longer',
    'flat, strip between lines, turned 90°: longer + opening',
    'flat, strip between lines, turned 90°: longer + slot',
    'flat, drawn shape, turned 20°: small opening',
    'flat, drawn shape, turned 20°: opening right across',
    'flat, drawn shape, turned 20°: slot right through',
    'flat, drawn shape, turned 20°: longer',
    'flat, drawn shape, turned 20°: longer + opening',
    'flat, drawn shape, turned 20°: longer + slot',
    'flat, drawn shape, turned 90°: small opening',
    'flat, drawn shape, turned 90°: opening right across',
    'flat, drawn shape, turned 90°: slot right through',
    'flat, drawn shape, turned 90°: longer',
    'flat, drawn shape, turned 90°: longer + opening',
    'flat, drawn shape, turned 90°: longer + slot',
    'flat, on a Part, turned 90°: slot right through',
    'flat, on a Part, turned 90°: longer + slot',
    'flat, split at zones, turned 90°: slot right through',
    'flat, split at zones, turned 90°: longer + slot',
    'flat, a side of it, turned 20°: small opening',
    'flat, a side of it, turned 20°: opening right across',
    'flat, a side of it, turned 90°: small opening',
    'flat, a side of it, turned 90°: opening right across',
    'flat, a side of it, turned 90°: slot right through',
    'flat, a side of it, turned 90°: longer',
    'flat, a side of it, turned 90°: longer + opening',
    'flat, a side of it, turned 90°: longer + slot',
    'curved, whole side, moved: longer + slot',
    'curved, whole side, turned 20°: longer + slot',
    'curved, whole side, turned 90°: opening right across',
    'curved, whole side, turned 90°: longer',
    'curved, whole side, turned 90°: longer + slot',
    'curved, on a Part, moved: longer + slot',
    'curved, on a Part, turned 20°: longer + slot',
    'curved, on a Part, turned 90°: longer',
    'curved, on a Part, turned 90°: longer + slot',
    'curved, split at zones, moved: longer + slot',
    'curved, split at zones, turned 20°: longer + slot',
    'curved, split at zones, turned 90°: opening right across',
    'curved, split at zones, turned 90°: longer',
    'curved, split at zones, turned 90°: longer + slot',
    'curved, inside of it, moved: longer + slot',
    'curved, inside of it, turned 20°: longer + slot',
    'curved, inside of it, turned 90°: opening right across',
    'curved, inside of it, turned 90°: longer',
    'curved, inside of it, turned 90°: longer + slot',
  ],
};

/** Cases of the random tests (areas-random.mjs): the test, what is wrong, the issue, the numbers of the cases. 45: two lines from edge to edge that cross beyond the old edge, the wedge behind it goes to one of the Areas beside them, another one after Undo or opened again; the total is right. */
export const WRONG_CASES = [
  ['windows', 'too little', 84, '0 8-10 14 26-28 43 48 51-52 54 58 60 62 65 67-68 81 83 93 108 110 112 122 125 137-138 141-142 144 147-148 152-153 157 163-164 167 169 172 182 185 187 201-202 218 220 227-228 230 232-233 236 243 245 265 269 276 279 284-285 292 304 312-314 318 320 324 326 335 344 351-352 359-360 364 369 378-379 394 399'],
  ['seam', 'Perimeter, whole side', 83, '0-4 6 8-23 25 27-35 37-50 52-58 60-62 64-79 81-88 90-111 113-140 142-172 174 176-187 189-191 193-199'],
  ['seam', 'm², on a Part', 83, '0 3-4 9-16 18 21-22 28-29 31 35 37-38 40-44 46-48 52 54 56 60 66-69 71 73-75 82 85-88 90 92 94-105 109 111 113-116 118-122 125 130 132-136 139 144-145 147 150-155 157-160 162-165 167-168 172 176 178-180 182 184 190-191 193-195 198'],
  ['seam', 'Perimeter, on a Part', 83, '0 3-4 9-16 18 21-22 28-29 31 35 37-38 40-44 46-48 52 54 56 60 66-69 71 73-75 82 85-88 90 92 94-105 109 111 113-116 118-122 125 130 132-136 139 144-145 147 150-155 157-160 162-165 167-168 172 176 178-180 182 184 190-191 193-195 198'],
  ['changed', 'm²', 85, '0-2 5-10 14 16 18-22 24-25 27 32-36 38-45 50-60 64-65 67-70 72-73 78 80-90 94-98 100-102 104-108 111-115 118-122 124-129 132-140 143-159 162-163 165-182 186-199 202-203 207 209-213 216-222 224-226 228-229 236-239 244 248-252 254 256-259 261 263-266 268 272 274-276 278-284 286-292 294-295 298-299'],
  ['changed', 'place', 85, '0-10 14-27 32-45 50-61 64-73 78-91 94-115 118-129 132-159 162-183 186-199 202-203 206-213 216-229 236-239 244-245 248-269 272-295 298-299'],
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
