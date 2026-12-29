// Quantity take-off: pure logic, testable in Node. Groups elements by parameters
// (Category, Type ...) and totals the number parameters of each group, like a Revit
// schedule. Totals use the exporter's exact values (paramNumbers / typeParamNumbers):
// Revit's display text is rounded ("86 m²"), so summing it would drift from Revit.
import { fieldValue, NONE, dateKey, byExact, thousandsIn, exactBeside } from './filter.js';
import { compareDates } from './dates.js';
import { valueKey, numberOf, sizesOf } from './colour.js';
import { isUnit, typed, written, runOf, unitName, sumPlaces, isFraction } from './units.js';
import { AREA_FIELD, SURFACE_FIELD, MASS_FIELD } from './amounts.js';
import { LEADING_NUMBER, unitOf, parseNumber } from './text.js';

export { unitOf };

export const COUNT = 'Count';
export const ELEMENT_ID = 'Element ID';
/** In the files only (CSV, Excel): each element's Revit UniqueId or IFC GlobalId, so a table can come back (ownimport.js). */
export const UNIQUE_ID = 'Unique ID';
/** Its Element key (keys.js), in the files too when the Unique IDs do not tell the elements apart (forFile). */
export const ELEMENT_KEY = 'Element key';
/** The volume every element may have (filter.js): the exporter's, in m³. */
const VOLUME = 'Volume (m³)';
/** The fields that are numbers, by name: the unit they are in; places: the decimals of one worked out; most: as many as it needs, up to this (a volume: 3, as Settings start with). */
const NUMBERS = { [VOLUME]: { unit: 'm³', most: 3 }, [AREA_FIELD]: { unit: 'm²', places: 2 }, [SURFACE_FIELD]: { unit: 'm²', places: 2 }, [MASS_FIELD]: { unit: 'kg', places: 1 } };
export const AGGREGATES = [
  { id: 'sum', label: 'Sum' },
  { id: 'avg', label: 'Average' },
  { id: 'min', label: 'Min' },
  { id: 'max', label: 'Max' },
];
/** A text column whose elements have different values. */
export const VARIES = Object.freeze({ varies: true });
/** Identifiers and names, never added up even when they look like numbers (a type called 200). */
const TEXT_FIELDS = new Set([ELEMENT_ID, UNIQUE_ID, 'Mark', 'Type Mark', 'Type Id', 'Category', 'Family', 'Type', 'Level', 'Material', 'File', 'Link', 'Zone']);
/** Whether a field's values are names, whatever they look like: they are not added up, nor put in order of size. */
export const isName = (name) => TEXT_FIELDS.has(name);
/** How a header says that its column isn't added up. */
const NOT_SUM = { avg: ', average', min: ', min', max: ', max' };
/** The unit a name says itself: "m³" for "Volume (m³)"; '' for "Area (gross)". */
const unitIn = (name) => { const u = /\(([^()]*)\)\s*$/.exec(name)?.[1] ?? ''; return isUnit(u) ? u : ''; };

const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const natural = (a, b) => collator.compare(String(a), String(b));
/** Natural order with "(none)" last. */
// dates in time ("10.12.2026" before "05.01.2027"), the rest in natural order
const byTime = (a, b) => { const x = dateKey(a), y = x && dateKey(b); return y ? compareDates(x, y) : 0; };
const byKey = (a, b) => (a === NONE) - (b === NONE) || byTime(a, b) || natural(a, b);
/** Decimals written in a display value: "0.10 m³" -> 2, "86 m²" -> 0, "1.234,5" -> 1; exact: its number, by which "1,234 m²" has 3 (1.234) or none (1234). */
export function decimalsOf(text, exact = null) {
  const m = String(text).match(LEADING_NUMBER);
  if (!m) return 0;
  const t = m[0].trim();
  const last = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
  if (last < 0) return 0;
  const sep = t[last];
  const other = sep === '.' ? ',' : '.';
  // one kind of separator written more than once groups thousands ("1.234.567")
  if (!t.includes(other) && t.split(sep).length > 2) return 0;
  const places = t.length - last - 1;
  if (places !== 3 || !(Math.abs(exact) > 990)) return places;   // (only a thousand and more has them set apart)
  const n = parseNumber(t);
  return byExact(n, () => thousandsIn(t), exact) === n ? places : 0;
}

/** The most decimals the CSV writes. */
const CSV_PLACES = 6;
/**
 * The decimals a number worked out needs, from k to most: as many as say the same as the six of the CSV. 3.5999999999999996
 * needs one (six say 3.600000), 8.525412 all six; one that is not 0 needs as many as don't say 0.
 */
function placesOf(n, k, most) {
  for (; k < most; k++) {
    const x = n * 10 ** k, whole = Math.round(x);
    // (0.49, not 0.5: a 5 in the seventh decimal is left to toFixed)
    if ((whole !== 0 || n === 0) && Math.abs(x - whole) < 0.49 * 10 ** (k - CSV_PLACES)) break;
  }
  return k;
}

/**
 * The exact number of a parameter on an element: the exporter's unrounded value when the
 * file has one (a Part's own share of its Element's own number: d.ownNumbers), else the number
 * in the display text. NaN when it is not a number.
 */
export const exactNumber = (d, name) => numberIn(d, name, fieldValue(d, name));
/** The same with its value (fieldValue) read already: a mass is long to work out. */
function numberIn(d, name, v) {
  if (TEXT_FIELDS.has(name)) return NaN;
  if (own(d.own, name)) return pick(d.ownNumbers, name, v);
  if (own(d.params, name)) return pick(d.paramNumbers, name, v);
  if (own(d.typeParams, name)) return pick(d.typeParamNumbers, name, v);
  if (NUMBERS[name]) return typeof v === 'number' ? v : NaN;
  return Array.isArray(v) ? NaN : numberOf(valueKey(v));
}
function pick(numbers, name, text) {
  const n = own(numbers, name) ? numbers[name] : null;
  return typeof n === 'number' && Number.isFinite(n) ? n : numberOf(valueKey(text));
}

/**
 * What a column holds over these elements: numbers with one unit (added up), or text. A unit written two
 * ways ("m³", "m3") is one (units.js unitName), said as it is written when all write it alike.
 * places: decimals to show, as the display text has them; 2 when the text is rounded to
 * whole numbers but the exact values are not ("86 m²" is 86.37); of volumes worked out, as many as they
 * need, three at most (sixInCsv: some are, and the CSV writes them as exactly as six decimals can). text: its values are no numbers
 * whatever they look like (a date, "12.2026"). numbersOut: an empty list, which gets the number of
 * each of ds (NaN: none).
 */
export function describeColumn(ds, name, text = false, numbersOut = null) {
  let numbers = 0, texts = 0, decimals = 0, fractional = false, sixInCsv = false;
  const units = new Set(), { places, most } = NUMBERS[name] ?? {};
  for (const d of ds) {
    const v = fieldValue(d, name), key = valueKey(v), n = text ? NaN : numberIn(d, name, v);
    numbersOut?.push(n);
    if (key === NONE) continue;
    if (!Number.isFinite(n)) { texts++; continue; }
    numbers++;
    const workedOut = typeof v === 'number';   // a number, not a text: it has no unit (0.0000004 as a text is "4e-7", and "e-7" would be read as one)
    units.add(workedOut ? '' : unitOf(key));
    if (workedOut && most) {
      sixInCsv = true;
      decimals = placesOf(n, decimals, most);
    } else decimals = Math.max(decimals, decimalsOf(key, n));
    if (isFraction(n)) fractional = true;
  }
  const same = new Set([...units].map(unitName)), numeric = numbers > 0 && texts === 0 && same.size <= 1;
  return {
    numeric,
    mixedUnits: same.size > 1,
    unit: numeric ? [...(units.size === 1 ? units : same)][0] ?? '' : '',
    places: places ?? sumPlaces(decimals, fractional),
    ...(sixInCsv && { sixInCsv }),
  };
}

/** A formula's number at the start of text, read as every one typed (units.js): { value, length }; null when none is there. Throws an Error that says how to write one that is refused. */
function formulaNumber(text) {
  const run = /^[\d.,]/.test(text) ? runOf(text) : '', t = typed(run);
  if (!/\d/.test(run)) return null;
  if (/ /.test(run)) throw new Error(t.error != null ? `“${run}” is two numbers. Write + - * or / between them` : `“${run}” can be one number or two. Write ${run.replace(/ /g, '')}`);
  if (/'/.test(run)) throw new Error(`Write ${run.replace(/'/g, '')}, not ${run}`);
  if (t.error != null) throw new Error(t.error || `“${run}” is no number. Write it as 1500 or 2.5`);
  if (/^\s*[\p{L}%‰°€$]/u.test(text.slice(run.length))) throw new Error(`A number has no unit in a formula. Write ${run}`);
  return { value: t.value, length: run.length };
}

/**
 * A formula column: numbers, [Parameter] names, + - * / and brackets, e.g.
 * "[Volume] * 2400" or "([Area] - 2,5) / 2" (a decimal comma is fine). Returns
 * { refs, evaluate(get) } where get(name) gives a number; the result is NaN when a value
 * is missing. Throws an Error with a readable message for a wrong formula.
 */
export function compileFormula(text) {
  const src = String(text ?? '');
  const tokens = [];
  for (let i = 0; i < src.length;) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '[') {
      const j = src.indexOf(']', i);
      if (j < 0) throw new Error('A [ has no closing ]');
      const name = src.slice(i + 1, j).trim();
      if (!name) throw new Error('Empty [ ] in the formula');
      tokens.push({ t: 'ref', v: name });
      i = j + 1;
      continue;
    }
    const num = formulaNumber(src.slice(i));
    if (num) { tokens.push({ t: 'num', v: num.value }); i += num.length; continue; }
    if ('+-*/()×−'.includes(c)) { tokens.push({ t: 'op', v: c === '×' ? '*' : c === '−' ? '-' : c }); i++; continue; }
    throw new Error(`Unexpected "${c}" in the formula; use [Parameter] names, numbers and + - * / ( )`);
  }
  if (!tokens.length) throw new Error('The formula is empty');
  let at = 0;
  const peek = () => tokens[at];
  const isOp = (v) => peek()?.t === 'op' && peek().v === v;
  const refs = new Set();
  // expr := term (('+'|'-') term)* ; term := factor (('*'|'/') factor)* ; factor := '-' factor | num | ref | '(' expr ')'
  function expr() {
    let f = term();
    while (isOp('+') || isOp('-')) {
      const op = tokens[at++].v, a = f, b = term();
      f = op === '+' ? (g) => a(g) + b(g) : (g) => a(g) - b(g);
    }
    return f;
  }
  function term() {
    let f = factor();
    while (isOp('*') || isOp('/')) {
      const op = tokens[at++].v, a = f, b = factor();
      f = op === '*' ? (g) => a(g) * b(g) : (g) => a(g) / b(g);
    }
    return f;
  }
  function factor() {
    const tk = tokens[at++];
    if (!tk) throw new Error('The formula ends too early');
    if (tk.t === 'op' && tk.v === '-') { const f = factor(); return (g) => -f(g); }
    if (tk.t === 'op' && tk.v === '+') return factor();
    if (tk.t === 'num') return () => tk.v;
    if (tk.t === 'ref') { refs.add(tk.v); return (g) => g(tk.v); }
    if (tk.t === 'op' && tk.v === '(') {
      const f = expr();
      if (!isOp(')')) throw new Error('A ( has no closing )');
      at++;
      return f;
    }
    throw new Error(`Unexpected "${tk.v}" in the formula`);
  }
  const f = expr();
  if (at < tokens.length) throw new Error(`Unexpected "${tokens[at].v}" in the formula`);
  return {
    refs: [...refs],
    evaluate: (get) => { const v = f(get); return Number.isFinite(v) ? v : NaN; },
  };
}

/** 12 significant digits: no 0.22999999999999998 from adding 0.1049 and 0.1251. */
const tidy = (v) => (v === 0 ? 0 : Number(v.toPrecision(12)));

// (one after the other, here and for the rows below: the browser takes about 124,000 at once as a function's arguments)
function aggregate(values, agg) {
  if (!values.length) return null;
  if (agg === 'min') return values.reduce((a, b) => Math.min(a, b));
  if (agg === 'max') return values.reduce((a, b) => Math.max(a, b));
  let s = 0;
  for (const v of values) s += v;
  return tidy(agg === 'avg' ? s / values.length : s);
}

/** The Count column's place in a spec's columns: it moves and goes away as the other columns do. */
export const countColumn = () => ({ name: COUNT, count: true });

/**
 * A Quantities spec as a page, a View or this browser saved it, checked: { groupBy, columns,
 * itemize, sort }, count: false when the Count column was taken away, and of: 'elements' or
 * 'areas' when only those are counted (CONTEXT.md, Area). A spec saved before
 * Count could move has no Count column: it gets one first, where it was shown, and a sort on a
 * column stays on that column. null when it is no spec.
 */
export function qtoSpec(raw) {
  if (!raw || !Array.isArray(raw.groupBy) || !Array.isArray(raw.columns)) return null;
  let has = false;
  const columns = raw.columns.filter((c) => c && c.name && (!c.count || (!has && (has = true)))).map((c) => (c.count ? countColumn() : { ...c }));
  const sort = raw.sort && typeof raw.sort.by === 'string' ? { ...raw.sort } : null;
  const out = { groupBy: raw.groupBy.map(String), columns, itemize: !!raw.itemize, sort };
  if (raw.of === 'elements' || raw.of === 'areas') out.of = raw.of;
  if (!has) {
    if (raw.count === false) out.count = false;
    else {
      columns.unshift(countColumn());
      if (sort && /^c\d+$/.test(sort.by)) sort.by = `c${Number(sort.by.slice(1)) + 1}`;
    }
  }
  return out;
}

/**
 * The take-off table.
 *   ds    element metadata (three.js userData) of the elements to count
 *   spec  { groupBy: [names], columns: [{ name, agg, formula? } | Count's { name: 'Count', count: true }], itemize, sort: { by, dir } | null, count? }
 *         Count: where it is among the columns; with none, first (a spec saved before it could
 *         move), or none at all with count: false (taken away);
 *         itemize: one row per element (with its Element ID; its Unique ID as the row's uid, for the files) instead of one per group;
 *         sort.by: a head key ('k0', 'count', 'c2' ...: c and the index in spec.columns), dir 1 or -1
 *   opts  { resolve(name) -> the name as written in the model, convert(unit) -> { scale, unit, places }
 *         or null: a column of numbers in `unit` ("mm", "m²") added up in another (Settings >
 *         Units, units.js; scale: how many of it in one of `unit`), isDate(name): a
 *         parameter of dates, which are never added up; asked once for each name, not for each
 *         element: the answer may take a look at them all; isText(name): an Own parameter of texts or of a list,
 *         whose values are never put in order of size }
 * Grouped by a field the viewer works out (Volume (m³) ...), its numbers are written as its column writes them, zeros at the end dropped, and
 * those written the same are one group.
 * Returns {
 *   head: [{ key, kind: 'key'|'count'|'value', name, label, numeric, unit, places, agg, formula, error,
 *            without: how many of ds have no number for a column of numbers: they are not in its total,
 *            sixInCsv: volumes worked out are in it (describeColumn) }],
 *   rows: [{ kind: 'group'|'item'|'subtotal'|'total', keys: [text], cells: [number|string|VARIES|null], members: [index into ds] }],
 * }  cells line up with head; keys with the 'key' columns (first in head).
 */
export function buildQto(ds, spec, opts = {}) {
  const resolve = opts.resolve ?? ((n) => n), dated = new Map();   // a parameter's name -> whether it is one of dates
  const isDate = (name) => { if (!dated.has(name)) dated.set(name, !!opts.isDate?.(name)); return dated.get(name); };
  const groupBy = (spec.groupBy ?? []).map(resolve);
  const keyNames = spec.itemize ? [...groupBy, ELEMENT_ID] : groupBy;
  // Count first when the spec has no place for it (saved before it could move), unless taken away
  let counted = false;
  const firstCount = !(spec.columns ?? []).some((c) => c?.count) && spec.count !== false;
  const columns = (spec.columns ?? []).map((c, i) => {
    if (c.count) {
      if (counted) return null;   // one Count
      counted = true;
      return { count: true, i };
    }
    const col = { ...c, i, name: c.formula != null ? c.name : resolve(c.name), agg: c.agg ?? 'sum' };
    if (c.formula != null) {
      try {
        const f = compileFormula(c.formula);
        for (const n of f.refs.map(resolve)) if (describeColumn(ds, n, isDate(n)).mixedUnits) throw new Error(`${n} is in different units, so nothing is worked out with it`);
        col.info = { numeric: true, unit: '', places: 2 };
        col.value = (d) => f.evaluate((n) => (isDate(resolve(n)) ? NaN : exactNumber(d, resolve(n))));
      } catch (err) {
        col.info = { numeric: false, unit: '', places: 0 };
        col.error = err.message;
        col.value = () => NaN;
      }
    } else {
      const numbers = [];
      col.info = describeColumn(ds, col.name, isDate(col.name), numbers);
      col.value = col.info.numeric ? (d, i) => numbers[i] : (d) => valueKey(fieldValue(d, col.name));
      // a field's numbers carry no unit; a parameter's unit is its text's
      const to = col.info.numeric && opts.convert?.(NUMBERS[col.name]?.unit ?? col.info.unit);
      if (to) {
        col.info = { numeric: true, mixedUnits: false, unit: to.unit, places: to.places };
        col.label = unitIn(col.name) ? col.name.replace(/\([^()]*\)\s*$/, `(${to.unit})`) : `${col.name} (${to.unit})`;
        col.value = (d, i) => numbers[i] * to.scale;
      }
    }
    return col;
  }).filter(Boolean);
  if (firstCount) columns.unshift({ count: true });

  // a number worked out as a key: as its column has it
  const workedOut = keyNames.map((n) => {
    const of = own(NUMBERS, n) ? NUMBERS[n] : null, to = of && (opts.convert?.(of.unit) ?? { scale: 1, unit: of.unit, places: of.places ?? of.most });
    return to && { ...to, label: n.replace(/\([^()]*\)\s*$/, `(${to.unit})`) };
  });
  const keyText = (d, k) => {
    const v = fieldValue(d, keyNames[k]), to = workedOut[k];
    return to && typeof v === 'number' && Number.isFinite(v) ? written(tidy(v * to.scale), to.places, true) : valueKey(v);   // (as its column rounds it)
  };

  // each element's values once
  const values = ds.map((d, i) => columns.map((c) => (c.count ? null : c.value(d, i))));
  const without = (ci) => values.reduce((n, v) => n + !Number.isFinite(v[ci]), 0);
  const countHead = { key: 'count', kind: 'count', name: COUNT, label: COUNT, numeric: true, places: 0 };
  const head = [
    ...keyNames.map((n, i) => ({ key: `k${i}`, kind: 'key', name: n, label: workedOut[i]?.label ?? n })),
    ...columns.map((c, ci) => (c.count ? countHead : {
      key: `c${c.i}`, kind: 'value', name: c.name, numeric: c.info.numeric, unit: c.info.unit, places: c.info.places,
      agg: c.info.numeric ? c.agg : null, formula: c.formula ?? null, error: c.error ?? null, mixedUnits: !!c.info.mixedUnits,
      label: (c.label ?? (c.info.unit && !unitIn(c.name) ? `${c.name} (${c.info.unit})` : c.name)) + ((c.info.numeric && NOT_SUM[c.agg]) || ''),
      ...(c.info.numeric ? { without: without(ci) } : {}), ...(c.info.sixInCsv && { sixInCsv: true }),
    })),
  ];
  const cellsOf = (members) => [
    ...columns.map((c, ci) => {
      if (c.count) return members.length;
      if (c.info.numeric) {
        const vs = [];
        for (const m of members) { const v = values[m][ci]; if (Number.isFinite(v)) vs.push(v); }
        return aggregate(vs, c.agg);
      }
      if (c.error) return null;
      const seen = new Set();
      for (const m of members) { const v = values[m][ci]; if (v !== NONE) seen.add(v); }
      return seen.size === 0 ? null : seen.size === 1 ? [...seen][0] : VARIES;
    }),
  ];

  // leaves: one per distinct combination of the key values, or one per element: two of the same ID (in two files, a link placed twice) are two
  const leaves = new Map();
  ds.forEach((d, i) => {
    // one row per element; a Part has a row of its own ("843064 · Zone 1", zones.js partData)
    const keys = keyNames.map((n, k) => (spec.itemize && k === keyNames.length - 1 ? String(d.item ?? d.id) : keyText(d, k)));
    const k = spec.itemize ? i : JSON.stringify(keys);
    let g = leaves.get(k);
    if (!g) leaves.set(k, (g = { keys, members: [] }));
    g.members.push(i);
  });
  const leafKind = spec.itemize ? 'item' : 'group';
  const leafRows = [...leaves.values()].map((g) => ({
    kind: leafKind, keys: g.keys, members: g.members, cells: [...g.keys, ...cellsOf(g.members)],
    ...(spec.itemize ? { uid: String(ds[g.members[0]].rowKey ?? ds[g.members[0]].uniqueId ?? '') } : {}),
  }));

  // order: by the keys (numbers by size, the rest natural, "(none)" last), or by the column the reader clicked
  const sizes = keyNames.map((n, k) => {
    if (isName(n) || isDate(n) || opts.isText?.(n)) return null;
    const texts = new Map();   // text -> [text, its number, how many rows have it]
    for (const { keys: { [k]: text }, members: [first] } of leaves.values()) {
      const t = texts.get(text);
      if (t) t[2]++; else if (text !== NONE) texts.set(text, [text, byExact(numberOf(text), () => thousandsIn(text), exactBeside(ds[first], n)), 1]);
    }
    const list = [...texts.values()], found = sizesOf(list, () => !!workedOut[k] || ds.some((d) => typeof exactBeside(d, n) === 'number'));
    return found && new Map(list.map(([text], i) => [text, found[i]]));
  });
  /** Two values of key column i: "(none)" last, and which is first of the others. */
  const inOrder = (i, a, b) => (sizes[i]?.has(a) && sizes[i].has(b) ? sizes[i].get(a) - sizes[i].get(b) || natural(a, b) : byKey(a, b));
  const byKeys = (a, b) => {
    for (let i = 0; i < a.keys.length; i++) { const c = inOrder(i, a.keys[i], b.keys[i]); if (c) return c; }
    return 0;
  };
  const col = spec.sort ? head.findIndex((h) => h.key === spec.sort.by) : -1;
  const dir = spec.sort?.dir === -1 ? -1 : 1;
  /** Two values of the clicked column: blanks last either way, numbers by size, dates in time, the rest natural; 0: the same. */
  const byValue = (x, y) => {
    const empty = (v) => v == null || v === VARIES || v === NONE || (typeof v === 'number' && !Number.isFinite(v));
    if (empty(x) || empty(y)) return { blank: empty(x) - empty(y) };
    if (col < keyNames.length) return { c: inOrder(col, x, y) * dir };
    return { c: (typeof x === 'number' && typeof y === 'number' ? x - y : byTime(x, y) || natural(x, y)) * dir };
  };
  const cmp = (a, b) => {
    if (col < 0) return byKeys(a, b);
    const v = byValue(a.cells[col], b.cells[col]);
    return (v.blank ?? v.c) || byKeys(a, b);
  };
  leafRows.sort(cmp);

  const rows = [];
  const nested = groupBy.length >= 1 && keyNames.length >= 2;
  if (nested) {
    // blocks by the first key, each followed by its subtotal (not for a block of one row: it is its own total)
    const blocks = new Map();
    for (const r of leafRows) {
      if (!blocks.has(r.keys[0])) blocks.set(r.keys[0], []);
      blocks.get(r.keys[0]).push(r);
    }
    let order = [...blocks.keys()].sort((a, b) => inOrder(0, a, b));
    if (col === 0) order = order.sort((a, b) => inOrder(0, a, b) * (a === NONE || b === NONE ? 1 : dir));
    else if (col > 0) {
      // the blocks follow the clicked column too: a number by the block's total (its subtotal, as
      // the column adds up), anything else by its first row (its rows are in that order already)
      const h = head[col], at = col - keyNames.length;
      const value = new Map(order.map((k0) => {
        const block = blocks.get(k0);
        return [k0, h.numeric && at >= 0 ? cellsOf(block.flatMap((r) => r.members))[at] : block[0].cells[col]];
      }));
      order.sort((a, b) => { const v = byValue(value.get(a), value.get(b)); return (v.blank ?? v.c) || inOrder(0, a, b); });
    }
    for (const k0 of order) {
      const block = blocks.get(k0);
      for (const r of block) rows.push(r);
      if (block.length < 2) continue;
      const members = block.flatMap((r) => r.members);
      const keys = keyNames.map((_, i) => (i === 0 ? k0 : i === keyNames.length - 1 ? 'Total' : ''));
      rows.push({ kind: 'subtotal', keys, members, cells: [...keys, ...cellsOf(members)] });
    }
  } else {
    for (const r of leafRows) rows.push(r);
  }
  if (keyNames.length) {
    const members = ds.map((_, i) => i);
    const keys = keyNames.map((_, i) => (i === 0 ? 'Total' : ''));
    rows.push({ kind: 'total', keys, members, cells: [...keys, ...cellsOf(members)] });
  } else if (!rows.length) {
    rows.push({ kind: 'total', keys: [], members: [], cells: cellsOf([]) });
  } else {
    rows[0].kind = 'total';   // no grouping: the one row is the total
  }
  return { head, rows };
}

/**
 * The spec with a Group by or a column moved (dragged, or Ctrl+arrow): from { list: 'group' |
 * 'col', i } to { list, i: the place it goes, before the one at i in that list as it is now (its
 * length: last) }. Across the lists a Group by becomes a column of its values (Sum, for numbers),
 * a column a Group by (a formula or Count cannot: they have no values to group by); one there already by that
 * name is not added twice. The sort stays on what it was on. Returns a new spec; null when the
 * move is refused or changes nothing.
 */
export function moveField(spec, from, to) {
  const groupBy = [...(spec.groupBy ?? [])], columns = [...(spec.columns ?? [])];
  const src = from?.list === 'group' ? groupBy : from?.list === 'col' ? columns : null;
  const dst = to?.list === 'group' ? groupBy : to?.list === 'col' ? columns : null;
  if (!src || !dst || !Number.isInteger(from.i) || from.i < 0 || from.i >= src.length || !Number.isInteger(to.i)) return null;
  const item = src[from.i];
  if (to.list === 'group' && from.list === 'col' && (item.formula != null || item.count)) return null;   // nothing to group by
  const at = Math.max(0, Math.min(to.i, dst.length));
  if (src === dst && (at === from.i || at === from.i + 1)) return null;   // where it is
  // what the sort is on, found again after the move
  const oldGroups = spec.groupBy ?? [], oldCols = spec.columns ?? [];
  const sortOn = (() => {
    const by = spec.sort?.by;
    if (!by || by === 'count') return by ?? null;
    const n = Number(by.slice(1));
    if (by[0] === 'k') return n < oldGroups.length ? { group: oldGroups[n] } : n === oldGroups.length && spec.itemize ? 'item' : null;
    return by[0] === 'c' && n < oldCols.length ? { col: oldCols[n] } : null;
  })();
  const same = (a, b) => String(a).toLocaleLowerCase() === String(b).toLocaleLowerCase();
  src.splice(from.i, 1);
  const put = src === dst && from.i < at ? at - 1 : at;
  let moved = item;
  if (from.list === to.list) dst.splice(put, 0, item);
  else if (to.list === 'col') {
    const there = columns.find((c) => c.formula == null && !c.count && same(c.name, item));
    if (there) moved = there;
    else columns.splice(put, 0, (moved = { name: item, agg: 'sum' }));
  } else {
    const there = groupBy.find((g) => same(g, item.name));
    if (there) moved = there;
    else groupBy.splice(put, 0, (moved = item.name));
  }
  let sort = null;
  if (sortOn === 'count') sort = spec.sort;
  else if (sortOn === 'item') sort = { ...spec.sort, by: `k${groupBy.length}` };
  else if (sortOn) {
    const was = sortOn.group ?? sortOn.col;
    const g = was === item ? (to.list === 'group' ? groupBy.indexOf(moved) : -1) : groupBy.indexOf(was);
    const c = was === item ? (to.list === 'col' ? columns.indexOf(moved) : -1) : columns.indexOf(was);
    if (g >= 0) sort = { ...spec.sort, by: `k${g}` };
    else if (c >= 0) sort = { ...spec.sort, by: `c${c}` };
  }
  return { ...spec, groupBy, columns, sort };
}

/** A cell as text for the table: numbers with the column's decimals. */
export function cellText(v, h) {
  if (v == null) return '';
  if (v === VARIES) return 'varies';
  if (typeof v === 'number') return written(v, h.kind === 'count' ? 0 : h.places ?? 2);
  return String(v);
}

/**
 * The table as it goes into a file: one row per element gets a Unique ID column after Element ID,
 * so the file can come back with values for Own parameters (ownimport.js). idsOf(index into ds), for
 * elements those do not tell apart: { key: the Element key, file: its File's name, or null }, columns
 * of their own after that (File unless the table has it).
 */
export function forFile(table, idsOf = null) {
  const at = table.head.findIndex((h) => h.kind === 'key' && h.name === ELEMENT_ID);
  if (at < 0 || !table.rows.some((r) => r.uid != null)) return table;
  const put = (list, more) => [...list.slice(0, at + 1), ...more, ...list.slice(at + 1)];
  const ids = table.rows.map((r) => (r.uid == null ? {} : { [UNIQUE_ID]: r.uid, ...(idsOf && { [ELEMENT_KEY]: idsOf(r.members[0]).key, File: idsOf(r.members[0]).file }) }));
  const names = [UNIQUE_ID, ...(idsOf ? [ELEMENT_KEY] : []), ...(ids.some((x) => x.File != null) && !table.head.some((h) => h.name === 'File') ? ['File'] : [])];
  return {
    head: put(table.head, names.map((name) => ({ key: `id ${name}`, kind: 'key', name, label: name }))),
    rows: table.rows.map((r, i) => ({ ...r, cells: put(r.cells, names.map((n) => ids[i][n] ?? null)) })),
  };
}

/** The decimal separator of a locale ("," in most of Europe). */
export const decimalSeparator = (locale) => (1.5).toLocaleString(locale).replace(/\d/g, '')[0] ?? '.';

/**
 * CSV that Excel opens right in the reader's region: ";" between fields where the decimal
 * separator is a comma, else ","; numbers without digit grouping, with the column's decimals, or
 * more where those would change them (0.0042 is not 0.00), to six: by a billionth of the number, or, for volumes
 * worked out (sixInCsv), by anything six decimals say; UTF-8 with a BOM. idsOf: see forFile.
 */
export function toCsv(table, locale, idsOf = null) {
  table = forFile(table, idsOf);
  const decimal = decimalSeparator(locale);
  const sep = decimal === ',' ? ';' : ',';
  const quote = (s) => (/[",;\n\r]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const field = (v, h) => {
    if (v == null || v === VARIES) return '';
    if (typeof v === 'number') {
      let k = h.kind === 'count' ? 0 : h.places ?? 2;
      if (h.sixInCsv) k = placesOf(v, k, CSV_PLACES);
      else while (k < CSV_PLACES && Math.abs(Number(v.toFixed(k)) - v) > 1e-9 * Math.abs(v)) k++;
      return v.toFixed(k).replace('.', decimal);
    }
    return quote(String(v));
  };
  const lines = [table.head.map((h) => quote(h.label)).join(sep)];
  for (const r of table.rows) lines.push(r.cells.map((v, i) => field(v, table.head[i])).join(sep));
  return '﻿' + lines.join('\r\n') + '\r\n';
}

/**
 * The table as spreadsheet rows (for xlsx.js): a title block, then the header and the rows;
 * numbers stay numbers, with the column's decimals.
 *   meta: [[label, value], ...] lines above the table (model, view, date, which elements); idsOf: see forFile
 */
export function toSheet(table, title, meta = [], idsOf = null) {
  table = forFile(table, idsOf);
  const rows = [[{ v: title, style: 'title' }]];
  for (const [k, v] of meta) rows.push([{ v: k, style: 'muted' }, { v }]);
  rows.push([]);
  const headRow = rows.length;
  rows.push(table.head.map((h) => ({ v: h.label, style: 'head', align: h.numeric ? 'right' : null })));
  for (const r of table.rows) {
    const bold = r.kind === 'subtotal' || r.kind === 'total';
    rows.push(r.cells.map((v, i) => {
      const h = table.head[i];
      if (v == null || v === VARIES) return bold ? { v: '', style: 'bold' } : null;
      if (typeof v === 'number') return { v, places: h.kind === 'count' ? 0 : h.places ?? 2, style: bold ? 'bold' : null };
      return { v: String(v), style: bold ? 'bold' : null };
    }));
  }
  // column widths from the longest text, within reason
  const widths = table.head.map((h, i) => {
    let w = h.label.length;
    for (const r of table.rows) {
      const v = r.cells[i];
      const len = typeof v === 'number' ? Math.abs(v).toFixed(h.places ?? 0).length + 1 : v == null || v === VARIES ? 0 : String(v).length;
      w = Math.max(w, len);
    }
    return Math.min(60, Math.max(8, w + 2));
  });
  widths[0] = Math.max(widths[0], 14);
  return { rows, widths, freeze: headRow + 1 };
}
