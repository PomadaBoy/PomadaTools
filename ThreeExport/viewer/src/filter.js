// Filtering by properties: pure logic on element metadata (three.js userData), so
// it can be tested in Node. An element matches when it passes the search, every
// facet and the rules (combined with AND or OR).

import { readDate, compareDates } from './dates.js';
import { isUnit, unitScale, toSI, typed, written, units, inUnit, atDefault, UNITS } from './units.js';
import { parseNumber, ungrouped } from './text.js';
import { AREA_FIELD, SURFACE_FIELD, MASS_FIELD, areaOf, massOf } from './amounts.js';

export { parseNumber };

export const OPERATORS = [
  { id: 'eq', label: 'equals' },
  { id: 'ne', label: 'does not equal' },
  { id: 'contains', label: 'contains' },
  { id: 'ncontains', label: 'does not contain' },
  { id: 'begins', label: 'begins with' },
  { id: 'gt', label: '>' },
  { id: 'ge', label: '≥' },
  { id: 'lt', label: '<' },
  { id: 'le', label: '≤' },
  { id: 'has', label: 'has value' },
  { id: 'hasnot', label: 'has no value' },
];
const NO_VALUE = new Set(['has', 'hasnot']);
const NEGATIVE = { ne: 'eq', ncontains: 'contains', hasnot: 'has' };

export const NONE = '(none)';

/** Quick facets: checkbox lists. A facet value of null or '' is shown as "(none)". */
export const FACETS = [
  { key: 'category', label: 'Category', values: (d) => [d.category] },
  { key: 'family', label: 'Family', values: (d) => [d.family] },
  { key: 'type', label: 'Type', values: (d) => [d.type] },
  { key: 'level', label: 'Level', values: (d) => [d.level] },
  { key: 'material', label: 'Material', values: (d) => (d.materials?.length ? d.materials : [null]) },
  // which file of the scene (the viewer shows this facet only with more than one file)
  { key: 'file', label: 'File', values: (d) => [d.file] },
  // the Zone of a Part, or the Zone an Element lies wholly in (shown only in a scene with Zones)
  { key: 'zone', label: 'Zone', values: (d) => [d.zone] },
];

export function facetValues(d, facet) {
  return facet.values(d).map((v) => (v == null || v === '' ? NONE : String(v)));
}

/** Fields every element has, usable in rules next to the Revit parameter names. */
export const FIELDS = {
  'Element ID': (d) => d.id,
  Category: (d) => d.category,
  Family: (d) => d.family,
  Type: (d) => d.type,
  Level: (d) => d.level,
  Mark: (d) => d.mark,
  Comments: (d) => d.comments,
  Material: (d) => d.materials ?? [],
  'Volume (m³)': (d) => d.volume_m3,
  // the area the file gives, the outside of the shape and the mass (amounts.js)
  [AREA_FIELD]: areaOf,
  [SURFACE_FIELD]: (d) => d.surface_m2,
  [MASS_FIELD]: (d) => massOf(d)?.kg,
  Link: (d) => d.link,
  'Unique ID': (d) => d.uniqueId,
  File: (d) => d.file,
  // IFC: where Volume came from, the IFC's own quantity or computed from the shape; a Part's: shared;
  // a drawing's solid that has none: why
  'Volume source': (d) => (d.noVolume ? `none: ${d.noVolume}` : d.volumeSource),
  // why a drawing's solid has no Surface: a face of it is left out
  'Surface source': (d) => d.noSurface && `none: ${d.noSurface}`,
  // a Part's Zone, or the Zone an Element lies wholly in (CONTEXT.md, Zone)
  Zone: (d) => d.zone,
};

const askedFor = new Map();   // a rule's value -> what it asks for: read once, not for every Element
/**
 * The number a rule's value is, read as every one typed (units.js): { value, unit }; or { error } (why, and
 * how to write it; '' when it is no number at all, or a size such as "300x600"), and write when it has two
 * marks. Its unit is one that is known, or any word or letter after a space ("230 V", "12 bags").
 */
function asked(text) {
  let q = askedFor.get(text);
  if (!q) {
    q = typed(text);
    if (q.unit && !isUnit(q.unit)) {
      const { unit } = q, before = String(text).trim().slice(0, -unit.length), number = before.trim();
      if (!/^[\p{L}%‰°€$]/u.test(unit) || /\s\d|\d\d/.test(unit)) q = { error: '' };
      else if (number === before) q = { error: `Not a number. Write ${number} ${unit}, or ${number}` };
    }
    if (askedFor.size > 200) askedFor.clear();
    askedFor.set(text, q);
  }
  return q;
}
/**
 * What follows the number a value is: its unit ("8.53 m³" -> "m³", "12 bags" -> "bags"), '' for
 * none; null when it is no number, or a code or a size that starts like one ("12A", "12/3",
 * "300x600", "5.1.3").
 */
function unitAfter(text) {
  const m = /^[-+]?(\d[\d.,]*|[.,]\d+)(\s*)(.*)$/s.exec(ungrouped(String(text).trim().replace(/−/g, '-')));
  if (!m || !/^(?:\d*[.,]?\d+|\d{1,3}(?:([.,])\d{3})(?:\1\d{3})*(?:[.,]\d+)?)$/.test(m[1])) return null;
  return !m[3] || isUnit(m[3]) || (m[2] && /^\p{L}{2,}[\p{L}.²³/ ]*$/u.test(m[3])) ? m[3] : null;
}
const THOUSANDS = /^\s*([-+−]?\d{1,3})[.,](\d{3})(?!\d)/;
/** Whether a text's number can be read two ways: "1,234 m²" is 1.234 or 1234. */
export const twoWays = (text) => THOUSANDS.test(text);
/** Its number with that comma or point setting thousands apart: 1234. */
export const thousandsIn = (text) => parseNumber(String(text).replace(THOUSANDS, '$1$2'));
/** Which of a text's two readings the number the file has beside it says: thousands() (thousandsIn) when that alone is near it, else n. */
export function byExact(n, thousands, exact) {
  const near = (x) => Math.abs(x - exact) <= 0.005 * Math.abs(exact);
  return typeof exact === 'number' && Number.isFinite(exact) && !near(n) && near(thousands()) ? thousands() : n;
}
/** A value's number; exact: the number the file has beside its text, which tells "1,234 m²" (1234) from "1,234 m²" (1.234). */
const numberIn = (v, exact) => byExact(parseNumber(v), () => thousandsIn(v), exact);
const lower = (v) => String(v).trim().toLocaleLowerCase();
/** A number's text to compare with another: 1.10 is not 1.1, but 1,1 is, and −5 with a long minus is -5. */
const plainNumber = (v) => ungrouped(lower(v).replace(/−/g, '-')).replace(',', '.');
/**
 * What a value's number is to be multiplied by to compare it with a rule's that says its unit (to): "4000 mm"
 * against "5 m" is 0.001. 1 when either says none, or one nobody knows; NaN, which matches nothing,
 * for units of two kinds (m and kg).
 */
function inUnitAsked(v, to) {
  const unit = to && unitAfter(v ?? '');
  if (!unit) return 1;
  return unitScale(unit, to) ?? (toSI(1, unit) && toSI(1, to) ? NaN : 1);
}

/**
 * Value of a parameter or field: Own parameters (d.own, the texts ownparams.js keeps; their
 * names are never a file's), instance parameters, then type parameters, then FIELDS.
 */
export function fieldValue(d, name) {
  if (d.own && Object.prototype.hasOwnProperty.call(d.own, name)) return d.own[name];
  if (d.params && Object.prototype.hasOwnProperty.call(d.params, name)) return d.params[name];
  if (d.typeParams && Object.prototype.hasOwnProperty.call(d.typeParams, name)) return d.typeParams[name];
  const f = FIELDS[name];
  return f ? f(d) : undefined;
}

const hasValue = (v) => v != null && String(v).trim() !== '';

/**
 * A parameter's value as a date, if it is one ("YYYY-MM-DD", or "YYYY-MM" for a month: dates.js),
 * else null. Strict: "1.2026" and "3.1415" are numbers.
 */
export function dateKey(v) {
  return v == null ? null : readDate(v, true)?.key ?? null;
}
/**
 * A rule's value against one that is a date (dv, its key): before it (-1), in it (0) or after
 * (1), read the way it was typed ("1.2027" too); a day or a month and a year ("2027"): the days
 * of that year. NaN when it is no date.
 */
function dateAgainst(dv, value) {
  const dw = readDate(value)?.key;
  if (dw) return compareDates(dv, dw);   // a day and a month: the days of that month
  const year = /^\s*(\d{4})\s*$/.exec(String(value))?.[1];
  return year ? Math.sign(Number(dv.slice(0, 4)) - Number(year)) : NaN;
}
const SIZE = { gt: (c) => c > 0, ge: (c) => c >= 0, lt: (c) => c < 0, le: (c) => c <= 0 };

/** The fields the viewer works out and shows rounded: what kind of number each is (units.js), in the first unit of its kind; table: the decimals Quantities have when they are others (qto.js NUMBERS). */
const SHOWN = { 'Volume (m³)': { kind: 'volume' }, [AREA_FIELD]: { kind: 'area' }, [SURFACE_FIELD]: { kind: 'area' }, [MASS_FIELD]: { kind: 'weight', table: 1 } };
/**
 * Whether a number the viewer worked out (si) is the one asked for ({ value, unit: '' for the field's own }): that very one, or as it is shown, rounded. In the
 * unit of Settings with the decimals set there, in another one with those it starts with. 0 is only what is nothing at all, not what is too small to show.
 * Quantities and the legend drop what counting leaves behind before they round, the details do not: 1.1024999999999998 is 1.103 there and 1.102 here, so both are it.
 */
function isShownAs({ kind, table }, si, { value: b, unit: said }) {
  const own = UNITS[kind][0][0], k = unitScale(own, said || own);
  if (k == null) return false;
  const [unit, , starts] = UNITS[kind].find(([u]) => unitScale(u, said || own) === 1) ?? [];   // (l is dm³)
  const a = si * k, now = units[kind];
  if (Math.abs(a - b) <= 1e-9 * (a !== 0 && Math.abs(a) < 1e-6 ? Math.abs(b) : Math.max(1, Math.abs(b)))) return true;   // (one so small is not 0)
  if (b === 0) return false;
  const places = [unit === now.unit ? now.decimals : starts, unit === own && atDefault(kind) ? table : null];
  const into = (v) => (unit === now.unit ? inUnit(kind, v) : v * k), x = into(si), reads = (n, p) => Math.abs(Number(written(n, p)) - b) <= 1e-9 * Math.abs(b);
  return places.some((p) => p != null && Math.abs(a - b) < 10 ** -p && [x, Number(x.toPrecision(12)), into(Number(si.toPrecision(10)))].some((n) => reads(n, p)));
}
/** exact: the number the file has beside the text v, when it has one; field: what kind of number the viewer worked out (SHOWN), if it did. */
function testOne(v, op, value, exact, field) {
  const number = typeof exact === 'number' || typeof v === 'number';
  switch (op) {
    case 'has': return hasValue(v);
    case 'eq': {
      if (!hasValue(v)) return false;
      if (lower(v) === lower(value)) return true;
      const dv = number ? null : dateKey(v), c = dv ? dateAgainst(dv, value) : NaN;
      if (!Number.isNaN(c)) return c === 0;
      // "8.53" equals "8.53 m³", "1.5" equals "1,5"; 12 is not 12A, 12/3 or 012, and a mark 1.1 is not 1.10
      const q = asked(value);
      if (q.error != null) return false;   // a text only, not the one of this value
      if (field && typeof v === 'number') return isShownAs(field, v, q);
      const unit = unitAfter(v), k = q.unit ? unitScale(unit, q.unit) : 1;
      if (unit == null || (q.unit && !unit) || k == null) return false;   // (12.5 m³ is 12.5 m3, 4000 mm is 4 m)
      if (!unit && !number) return plainNumber(v) === plainNumber(value);
      const a = numberIn(v, exact) * k, b = q.value;
      return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
    }
    case 'contains': return hasValue(v) && lower(v).includes(lower(value));
    case 'begins': return hasValue(v) && lower(v).startsWith(lower(value));
    default: {
      // dates: later and earlier; against what is no date, or no number (ruleNote says so): neither
      const dv = number ? null : dateKey(v), q = asked(value);
      if (!dv && q.error != null) return false;
      const k = dv ? 1 : inUnitAsked(field && typeof v === 'number' ? `1 ${UNITS[field.kind][0][0]}` : v, q.unit), a = dv ? 0 : numberIn(v, exact) * k, b = q.value;
      return SIZE[op]?.(dv ? dateAgainst(dv, value) : Math.abs(a - b) <= (k === 1 ? 0 : 1e-9 * Math.abs(b)) ? 0 : a - b) ?? false;
    }
  }
}

/** A rule is complete when it has a parameter name and, if the operator needs one, a value. */
export function ruleComplete(rule) {
  return !!(rule && rule.name && rule.name.trim() && (NO_VALUE.has(rule.op) || String(rule.value ?? '').trim() !== ''));
}

export const operatorNeedsValue = (op) => !NO_VALUE.has(op);

/**
 * Tests one rule. Multi-valued fields (Material) match when any value matches;
 * the negative operators then mean that no value matches.
 */
export function testRule(d, rule, resolveName = (n) => n) {
  const name = resolveName(rule.name.trim()), v = fieldValue(d, name), exact = exactBeside(d, name);
  const positive = NEGATIVE[rule.op] ?? rule.op;
  const values = Array.isArray(v) ? v : [v];
  const any = (values.length ? values : [undefined]).some((x) => testOne(x, positive, rule.value ?? '', exact, SHOWN[name]));
  return NEGATIVE[rule.op] ? !any : any;
}
const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
/** The exact number beside the text fieldValue gives, or undefined: the file's, or a Part's share of its Element's own number (d.ownNumbers). */
export function exactBeside(d, name) {
  if (has(d.own, name)) return d.ownNumbers?.[name];
  return has(d.params, name) ? d.paramNumbers?.[name] : has(d.typeParams, name) ? d.typeParamNumbers?.[name] : undefined;
}

/** Whether a parameter's value on an element is a date. */
export function isDate(d, name) {
  const v = exactBeside(d, name) == null ? fieldValue(d, name) : null;
  return typeof v === 'string' && !!dateKey(v);
}
/** Whether a rule compares with something that is no date ("10/12/2027"): among dates it matches none, whichever way it asks. */
export const ruleUnread = (rule) => ruleComplete(rule) && (rule.op in SIZE || rule.op === 'eq' || rule.op === 'ne') && Number.isNaN(dateAgainst('2000-01-01', rule.value));

export const DATE_NOTE = 'These are dates: write 10.12.2027, 2027-12-10, 12.2027 or 2027.';
/**
 * What is wrong with a rule's value and how to write it, to say under the rule; '' when nothing is. dates:
 * the parameter has dates; there(text): whether an Element has that very text, which "equals" finds
 * though it is refused as a number (Filter on value puts a File's own text there); more(value): whether
 * others, written another way, equal that number.
 */
export function ruleNote(rule, { dates = false, there = () => false, more = () => false } = {}) {
  if (dates) return ruleUnread(rule) ? DATE_NOTE : '';
  const size = rule.op in SIZE;
  if (!ruleComplete(rule) || !(size || rule.op === 'eq' || rule.op === 'ne')) return '';
  const { error, write } = asked(rule.value);
  if (error == null || (!size && !write)) return '';
  if (!size && there(rule.value)) return more(write) ? `Only this very text is found. For the number write ${write}.` : '';
  return error ? `${error}.` : 'Not a number. Write one, as 1500 or 2.5 m.';
}

/** Text the search box looks in: ID, names and every parameter value, lower case. */
export function searchText(d) {
  const parts = [d.id, d.category, d.family, d.type, d.level, d.mark, d.comments, d.link, d.zone, ...(d.materials ?? []), ...Object.values(d.own ?? {})];
  for (const v of Object.values(d.params ?? {})) parts.push(v);
  for (const v of Object.values(d.typeParams ?? {})) parts.push(v);
  return parts.filter((x) => x != null && x !== '').join('\n').toLocaleLowerCase();
}

/**
 * state: {
 *   search: string,
 *   excluded: { [facetKey]: Set<string> }   unchecked facet values
 *   rules: [{ name, op, value }],
 *   combine: 'and' | 'or',
 * }
 */
export function emptyFilter() {
  return { search: '', excluded: Object.fromEntries(FACETS.map((f) => [f.key, new Set()])), rules: [], combine: 'and' };
}

/** A filter as a View saves it (viewstate.js), read into f: whatever is missing or damaged is as in an empty one. Returns f. */
export function readFilter(saved, f = emptyFilter()) {
  f.search = String(saved.search ?? '');
  f.combine = saved.combine === 'or' ? 'or' : 'and';
  f.rules = Array.isArray(saved.rules) ? saved.rules.map((r) => ({ name: String(r.name ?? ''), op: String(r.op ?? 'eq'), value: String(r.value ?? '') })) : [];
  for (const { key } of FACETS) f.excluded[key] = new Set((Array.isArray(saved.excluded?.[key]) ? saved.excluded[key] : []).map(String));
  return f;
}

/**
 * A value's new name (a Zone renamed, a File replaced by a version called otherwise) in a
 * filter, the live one or one as a View saves it: where it is unticked, and in rules that ask for
 * it. Whether anything changed.
 */
export function renameValue(f, facet, from, to) {
  if (!f || from === to) return false;
  let changed = false;
  const off = f.excluded?.[facet], label = lower(FACETS.find((x) => x.key === facet).label);
  if (off instanceof Set) { if (off.delete(from)) { off.add(to); changed = true; } } else if (Array.isArray(off) && off.includes(from)) {
    f.excluded[facet] = off.map((v) => (v === from ? to : v));
    changed = true;
  }
  for (const r of f.rules ?? []) if ((r.op === 'eq' || r.op === 'ne') && lower(r.name) === label && lower(r.value) === lower(from)) { r.value = to; changed = true; }
  return changed;
}

export function filterActive(state) {
  return !!(state.search.trim() || FACETS.some((f) => state.excluded[f.key]?.size) || state.rules.some(ruleComplete));
}

/** el: { d (userData), text (searchText) } */
export function matches(el, state, resolveName) {
  const d = el.d;
  const terms = state.search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length) {
    const text = el.text ?? searchText(d);
    if (!terms.every((t) => text.includes(t))) return false;
  }
  for (const f of FACETS) {
    const ex = state.excluded[f.key];
    if (ex?.size && !facetValues(d, f).some((v) => !ex.has(v))) return false;
  }
  const rules = state.rules.filter(ruleComplete);
  if (rules.length) {
    const test = (r) => testRule(d, r, resolveName);
    if (state.combine === 'or' ? !rules.some(test) : !rules.every(test)) return false;
  }
  return true;
}
