// Own parameters (CONTEXT.md): parameters added in the viewer, not in any File. Each has a kind:
// text, a number with an optional unit, yes/no, one of a list of values, or a date. Every
// Element has every one, empty until a value is set. Values are kept by Element key, so they
// follow an Element into a newer Version; Save file writes them (README, "File format"):
//
//   <script id="pb-params" type="application/json">{ version: 1,
//     defs: [{ name, kind, unit?, list?, format? }],
//     values: { "<Element key>": { "<name>": value } } }</script>
//
//   value   text, list: a string; number: a number; yes/no: true or false; date: "YYYY-MM-DD",
//           or "YYYY-MM" when its format is a month (dates.js)
//
// The viewer reads values the way it reads a File's parameters: each Element's data gets a row
// (row(key), the same object for good) holding the display text of every value set, which
// Filter, Colour by and Quantities read like any parameter ("12.5 m³", "Yes", "10.12.2026").
// Values on Elements not in the scene (a File taken out, or gone from a newer Version) are
// kept, so putting the File back or going back to the previous Version brings them back;
// Save file writes only those on the Elements in the scene.
//
// Every change returns a step, which undo(step) takes back; the viewer keeps one Undo history
// with Hide and Isolate.

import { readIn, exact } from './units.js';
import { DATE_FORMATS, DEFAULT_DATE_FORMAT, dateFormat, isDateFormat, readDate, formatDate, excelDay, isoDay, dayNumber, dayOfNumber } from './dates.js';
import { fold } from './text.js';

export { DATE_FORMATS };
/** A number as it is shown and read back: up to 10 significant digits, a point, no grouping. */
export { exact as formatNumber } from './units.js';

export const KINDS = ['text', 'number', 'yesno', 'list', 'date'];
export const KIND_LABELS = { text: 'Text', number: 'Number', yesno: 'Yes / No', list: 'List of values', date: 'Date' };
/** Units offered for a number (any short text is allowed). */
export const UNITS = ['', 'm', 'm²', 'm³', 'kg', 't', 'pcs', '%'];
export const VERSION = 1;

const MAX_NAME = 60, MAX_UNIT = 12, MAX_TEXT = 2000, MAX_LIST = 200;

// ---------- values: parsing and display ----------
const YES = new Set(['yes', 'y', 'true', '1', 'da', 'x', '✓']);
const NO = new Set(['no', 'n', 'false', '0', 'ne']);

/** The text of a value of def, as Filter, Colour by and Quantities read it. */
export function valueText(def, value) {
  if (value == null) return '';
  switch (def.kind) {
    case 'number': return `${exact(value)}${def.unit ? ` ${def.unit}` : ''}`;
    case 'yesno': return value ? 'Yes' : 'No';
    case 'date': return formatDate(value, def.format ?? DEFAULT_DATE_FORMAT);
    default: return String(value);
  }
}

/**
 * Reads what was typed or imported for def: { value } (null: empty, clears it), or
 * { error } with words for the reader; a list value not in the list gives { error, add: value }.
 * A number may say its unit, or another of the kind, which is turned into def's (units.js readIn);
 * from: the unit of a text that says none, when it is not def's (a column's: ownimport.js).
 */
export function parseValue(def, input, from = def.unit) {
  if (input == null) return { value: null };
  if (typeof input === 'string' && input.trim() === '') return { value: null };
  switch (def.kind) {
    case 'text': {
      const s = String(input).trim();
      return s.length > MAX_TEXT ? { error: `At most ${MAX_TEXT} characters` } : { value: s };
    }
    case 'number': {
      if (typeof input === 'number') return Number.isFinite(input) ? { value: input } : { error: 'Not a number' };
      return readIn(input, def.unit, from);
    }
    case 'yesno': {
      if (typeof input === 'boolean') return { value: input };
      const s = fold(input);
      if (YES.has(s)) return { value: true };
      if (NO.has(s)) return { value: false };
      return { error: 'Yes or No' };
    }
    case 'list': {
      const s = String(input).trim();
      const found = def.list.find((v) => fold(v) === fold(s));
      return found != null ? { value: found } : { error: `"${s}" is not in the list`, add: s };
    }
    case 'date': {
      // a day ("YYYY-MM-DD"), or a month ("YYYY-MM") when the format is one: typed any of the six
      // ways (dates.js); a day typed for a month is taken as its month
      const f = dateFormat(def.format ?? DEFAULT_DATE_FORMAT);
      let key = null;
      if (typeof input === 'number') {
        // a spreadsheet's date cell is a day number; 12.2026 is a month Excel left a number
        key = Number.isInteger(input) || input >= 1000 ? excelDay(input) : readDate(String(input))?.key ?? null;
      } else if (input instanceof Date) {
        key = Number.isNaN(input.getTime()) ? null : isoDay(input.getFullYear(), input.getMonth() + 1, input.getDate());
      } else key = readDate(input)?.key ?? null;
      if (!key) return { error: `Not a date: write it as ${f.label}` };
      if (f.month) return { value: key.slice(0, 7) };
      return key.length === 10 ? { value: key } : { error: `Give the day too, as in ${f.label}` };
    }
    default: return { error: 'Unknown kind' };
  }
}

/**
 * Renames a parameter in a set-up shaped like a View's state: the filter's rules, Colour by's
 * parameter and the Quantities table (grouping, columns, [names] in formulas). The viewer's
 * live set-up and each saved View have this shape. Names are compared without case. Returns
 * whether anything changed.
 */
export function renameIn(state, from, to) {
  const same = (n) => typeof n === 'string' && fold(n) === fold(from);
  let changed = false;
  for (const r of state?.filter?.rules ?? []) if (same(r.name)) { r.name = to; changed = true; }
  if (state?.colour && same(state.colour.field)) { state.colour.field = to; changed = true; }
  const spec = state?.qto?.spec;
  if (spec) {
    if (Array.isArray(spec.groupBy) && spec.groupBy.some(same)) { spec.groupBy = spec.groupBy.map((n) => (same(n) ? to : n)); changed = true; }
    for (const c of Array.isArray(spec.columns) ? spec.columns : []) {
      if (typeof c.formula === 'string') {
        const f = c.formula.replace(/\[([^\]]+)\]/g, (m, n) => (same(n.trim()) ? `[${to}]` : m));
        if (f !== c.formula) { c.formula = f; changed = true; }
      } else if (same(c.name)) { c.name = to; changed = true; }
    }
  }
  return changed;
}

/** A definition from saved or typed data, cleaned; null when it cannot be one. */
export function cleanDef(x) {
  if (!x || typeof x !== 'object') return null;
  const name = String(x.name ?? '').trim();
  if (!name || name.length > MAX_NAME || !KINDS.includes(x.kind)) return null;
  const def = { name, kind: x.kind };
  if (x.kind === 'number') def.unit = String(x.unit ?? '').trim().slice(0, MAX_UNIT);
  if (x.kind === 'list') def.list = cleanList(x.list);
  if (x.kind === 'date') def.format = isDateFormat(x.format) ? x.format : DEFAULT_DATE_FORMAT;
  return def;
}
function cleanList(list) {
  const out = [], seen = new Set();
  for (const v of Array.isArray(list) ? list : []) {
    const s = String(v ?? '').trim();
    if (s && !seen.has(fold(s)) && out.length < MAX_LIST) { seen.add(fold(s)); out.push(s); }
  }
  return out;
}
const copyDef = (d) => ({ ...d, ...(d.list ? { list: [...d.list] } : {}) });

/**
 * The Own parameters of a page. saved: Save file's block (or null). Names are unique, compared
 * without case. taken(name): whether a File has a parameter (or field) of that name; a new or
 * renamed own parameter may not.
 */
export class OwnParams {
  constructor(saved = null) {
    this._defs = [];
    this._values = new Map();   // Element key -> Map(name -> value)
    this._rows = new Map();     // Element key -> { name: text } (each Element's data has its row)
    if (saved && typeof saved === 'object') this._load(saved);
  }

  /** What has these keys, in words, for a step's text; the viewer knows Parts, Areas and Zones from Elements. */
  words(keys) { return `${keys.length} element${keys.length === 1 ? '' : 's'}`; }

  _load(saved) {
    for (const x of Array.isArray(saved.defs) ? saved.defs : []) {
      const def = cleanDef(x);
      if (def && !this.def(def.name)) this._defs.push(def);
    }
    const values = saved.values && typeof saved.values === 'object' ? saved.values : {};
    for (const [key, row] of Object.entries(values)) {
      if (!row || typeof row !== 'object') continue;
      for (const [name, v] of Object.entries(row)) {
        const def = this.def(name);
        if (!def) continue;
        // a saved value is taken as typed: a list value missing from the list is added to it
        let r = parseValue(def, v);
        if (r.add != null) { def.list.push(r.add); r = { value: r.add }; }
        if (r.value != null) this._put(key, def.name, r.value);
      }
    }
  }

  /** The definitions, in the order made: [{ name, kind, unit?, list?, format? }] (copies). */
  get defs() { return this._defs.map(copyDef); }
  /** The definition named name (any case), or null. The object itself: do not change it. */
  def(name) { return this._defs.find((d) => fold(d.name) === fold(name)) ?? null; }

  /** An Element's row: { name: display text } of its values, the same object while the page lives. */
  row(key) {
    let r = this._rows.get(key);
    if (!r) { r = {}; this._rows.set(key, r); }
    return r;
  }

  /** The value of name on the Element with key, or null. */
  get(key, name) {
    const def = this.def(name);
    return def ? this._values.get(key)?.get(def.name) ?? null : null;
  }

  /** How many Elements (of keys, or of all kept) have a value of name; without name, any value. */
  count(name = null, keys = null) {
    const def = name == null ? null : this.def(name);
    if (name != null && !def) return 0;
    let n = 0;
    for (const key of keys ?? this._values.keys()) {
      const m = this._values.get(key);
      if (m && (def ? m.has(def.name) : m.size)) n++;
    }
    return n;
  }

  /** What typing or importing input for name gives: { value } or { error, add? }. */
  parse(name, input) {
    const def = this.def(name);
    return def ? parseValue(def, input) : { error: `No own parameter "${name}"` };
  }

  /** Why name cannot be a new name ('' when it can), and a name that can be. */
  check(name, taken = () => false, except = null) {
    const n = String(name ?? '').trim();
    if (!n) return { error: 'Give it a name' };
    if (n.length > MAX_NAME) return { error: `At most ${MAX_NAME} characters` };
    const own = this.def(n);
    if (own && own !== except) return { error: `There is an own parameter "${own.name}" already` };
    if (taken(n)) {
      let suggest = `${n} (own)`;
      for (let i = 2; taken(suggest) || (this.def(suggest) && this.def(suggest) !== except); i++) suggest = `${n} (own ${i})`;
      return { error: `A file has a parameter "${n}" already`, suggest };
    }
    return { error: '' };
  }

  /** Adds a definition { name, kind, unit?, list? }: { step } or { error, suggest? }. */
  define(spec, taken = () => false) {
    const c = this.check(spec?.name, taken);
    if (c.error) return c;
    const def = cleanDef(spec);
    if (!def) return { error: 'Choose a kind' };
    this._defs.push(def);
    return { step: { kind: 'define', name: def.name, def, text: `Added ${def.name}` } };
  }

  /**
   * Changes a number's unit, a list's values (in their order) or a date's format: { step }, or
   * { error } for a format it cannot take. Values no longer in the list are cleared (cleared:
   * how many); a date written as a month from now on loses its day (dropped: how many). A
   * month cannot become a day: a format with the day only while there are no values.
   */
  update(name, { unit, list, format } = {}) {
    const def = this.def(name);
    if (!def) return { error: `No own parameter "${name}"` };
    let to = null;
    if (def.kind === 'date' && format != null && format !== def.format) {
      if (!isDateFormat(format)) return { error: 'Choose a format' };
      to = dateFormat(format);
      const n = this.count(def.name);
      if (!to.month && dateFormat(def.format).month && n) {
        return { error: `${n === 1 ? 'Its value has' : `Its ${n} values have`} no day: clear ${n === 1 ? 'it' : 'them'} first, or keep a month format` };
      }
    }
    const before = copyDef(def);
    const cleared = [];   // [key, value before] of the values changed, for Undo
    let dropped = 0;
    if (def.kind === 'number' && unit != null) def.unit = String(unit).trim().slice(0, MAX_UNIT);
    if (def.kind === 'list' && list != null) {
      def.list = cleanList(list);
      for (const [key, m] of this._values) {
        const v = m.get(def.name);
        if (v == null) continue;
        const now = def.list.find((x) => fold(x) === fold(v));
        if (now == null) { cleared.push([key, v]); this._put(key, def.name, null); }
        else if (now !== v) this._put(key, def.name, now);
      }
    }
    if (to) {
      def.format = to.id;
      if (to.month) {
        for (const [key, m] of this._values) {
          const v = m.get(def.name);
          if (typeof v === 'string' && v.length > 7) { cleared.push([key, v]); this._put(key, def.name, v.slice(0, 7)); dropped++; }
        }
      }
    }
    this._retext(def);
    const text = to ? `${def.name} written as ${to.label}` : `Changed ${def.name}`;
    return { step: { kind: 'update', name: def.name, def, before, cleared, text }, cleared: to ? 0 : cleared.length, dropped };
  }

  /** Renames name to `to`, keeping its values: { step } or { error, suggest? }. */
  rename(name, to, taken = () => false) {
    const def = this.def(name);
    if (!def) return { error: `No own parameter "${name}"` };
    const target = String(to ?? '').trim();
    if (target === def.name) return { step: null };
    const c = this.check(target, taken, def);
    if (c.error) return c;
    const from = def.name;
    this._renameTo(def, target);
    return { step: { kind: 'rename', def, from, to: target, text: `Renamed ${from} to ${target}` } };
  }

  /** Deletes name and its values: { step } (step.count: how many Elements had a value). */
  remove(name) {
    const def = this.def(name);
    if (!def) return { error: `No own parameter "${name}"` };
    const at = this._defs.indexOf(def);
    const values = [];
    for (const [key, m] of this._values) if (m.has(def.name)) values.push([key, m.get(def.name)]);
    for (const [key] of values) this._put(key, def.name, null);
    this._defs.splice(at, 1);
    return { step: { kind: 'remove', def: copyDef(def), at, values, count: values.length, text: `Deleted ${def.name}` } };
  }

  /** Gives `to` the values `from` has, as a new piece of an Area takes them; except: names left out. No step: they go with what was made. */
  copy(from, to, except = []) {
    for (const [name, v] of this._values.get(from) ?? []) if (!except.includes(name)) this._put(to, name, v);
  }

  /**
   * Values for keys at once: [[key, name, value], ...], null for none: an Area's numbers shared by the pieces lines cut it
   * into, or those a full face has of others. No step of its own: takeBack(what this returns) goes with the Undo of what it was for.
   */
  give(list) {
    return list.map(([key, name, value]) => {
      const def = this.def(name), old = this.get(key, name);
      if (def) this._put(key, def.name, value);
      return { key, def, name, old, value };
    });
  }
  /**
   * Those values as they were before give(), also where others were given since: they were for what is no longer there.
   * since: the steps made after it that can still be taken back. The first of them that would put back a value given goes
   * back to what was before that instead.
   */
  takeBack(before, since = []) {
    const steps = since.flatMap((s) => (s?.kind === 'batch' ? s.steps : [s])).filter((s) => s?.kind === 'values' || s?.kind === 'remove');
    for (const x of before) {
      const def = this._of(x), name = def?.name ?? x.def?.name;
      if (def) this._put(x.key, def.name, x.old);
      for (const s of steps) {
        const had = s.def?.name === name && (s.kind === 'values' ? s.before : s.values).find(([key]) => key === x.key);
        if (!had) continue;
        if (had[1] === x.value) had[1] = x.old;
        break;
      }
    }
  }

  /**
   * Sets name to value (already parsed: see parse; null clears it) on the Elements with keys.
   * A list value not in the list is added to it. Returns the step, or null when nothing changed.
   */
  set(keys, name, value) {
    const def = this.def(name);
    if (!def) return null;
    let added = null;
    if (value != null && def.kind === 'list' && !def.list.some((x) => fold(x) === fold(value))) {
      added = String(value).trim();
      def.list.push(added);
    }
    const before = [];
    for (const key of new Set(keys)) {
      const old = this._values.get(key)?.get(def.name) ?? null;
      if (old === value) continue;
      before.push([key, old]);
      this._put(key, def.name, value);
    }
    if (!before.length && added == null) return null;
    const what = value == null ? `Cleared ${def.name}` : `${def.name} = ${valueText(def, value)}`;
    return { kind: 'values', name: def.name, def, before, value, added, count: before.length, text: `${what} on ${this.words(before.map(([key]) => key))}` };
  }

  /** The definition a step was of, whatever it is called now. */
  _of(step) { return this._defs.includes(step.def) ? step.def : this.def(step.name); }

  /** Takes a step back: a value given since stays. Returns the names whose values or definition changed. */
  undo(step) {
    if (!step) return [];
    switch (step.kind) {
      case 'values': {
        const def = this._of(step);
        if (!def) return [];
        let any = step.added != null;
        for (const [key, old] of step.before) {
          if ((this._values.get(key)?.get(def.name) ?? null) !== (step.value ?? null)) continue;
          this._put(key, def.name, old);
          any = true;
        }
        if (step.added != null && !this._uses(def.name, step.added)) def.list = def.list.filter((x) => x !== step.added);
        return any ? [def.name] : [];
      }
      case 'define': {
        const def = this._of(step);
        if (!def || this.count(def.name)) return [];   // it has values given since: they stay, and it with them (Delete asks)
        for (const r of this._rows.values()) delete r[def.name];
        this._defs.splice(this._defs.indexOf(def), 1);
        return [def.name];
      }
      case 'update': {
        const def = this._of(step);
        if (!def) return [];
        step.before.name = def.name;   // (renamed since, it keeps that name)
        Object.assign(def, copyDef(step.before));
        for (const [key, v] of step.cleared) this._put(key, def.name, v);
        this._retext(def);
        return [def.name];
      }
      case 'rename': {
        const def = this._of({ def: step.def, name: step.to });
        if (!def || (this.def(step.from) && this.def(step.from) !== def)) return [];
        const now = def.name;
        this._renameTo(def, step.from);
        return [now, step.from];
      }
      case 'batch': {
        // several changes as one (an import): the last first
        const names = new Set();
        for (const s of [...step.steps].reverse()) for (const n of this.undo(s)) names.add(n);
        return [...names];
      }
      case 'remove': {
        if (this.def(step.def.name)) return [];
        this._defs.splice(Math.min(step.at, this._defs.length), 0, copyDef(step.def));
        for (const [key, v] of step.values) this._put(key, step.def.name, v);
        return [step.def.name];
      }
      default: return [];
    }
  }

  /**
   * Save file's block: the definitions, and the values of the Elements whose keys are in
   * `present` (a Set or Map of Element keys). null when there is no own parameter.
   */
  save(present = null) {
    if (!this._defs.length) return null;
    const values = {};
    for (const [key, m] of this._values) {
      if (!m.size || (present && !present.has(key))) continue;
      values[key] = Object.fromEntries(m);
    }
    return { version: VERSION, defs: this.defs, values };
  }

  // ---------- inside ----------
  _uses(name, value) { for (const m of this._values.values()) if (m.get(name) === value) return true; return false; }

  _put(key, name, value) {
    let m = this._values.get(key);
    if (value == null) {
      if (!m) return;
      m.delete(name);
      if (!m.size) this._values.delete(key);
      if (this._rows.has(key)) delete this._rows.get(key)[name];
      return;
    }
    if (!m) { m = new Map(); this._values.set(key, m); }
    m.set(name, value);
    this.row(key)[name] = valueText(this.def(name), value);
  }

  /** The rows' texts of def again (its unit changed). */
  _retext(def) {
    for (const [key, m] of this._values) if (m.has(def.name)) this.row(key)[def.name] = valueText(def, m.get(def.name));
  }

  _renameTo(def, to) {
    const from = def.name;
    def.name = to;
    for (const [key, m] of this._values) {
      if (!m.has(from)) continue;
      const v = m.get(from);
      m.delete(from);
      m.set(to, v);
      const r = this.row(key);
      delete r[from];
      r[to] = valueText(def, v);
    }
  }
}

/**
 * How Colour by reads and labels the values of a date parameter (colour.js, opts.dates): the
 * day number of a value as shown, and a day number written in the parameter's format.
 */
export function dateScale(def) {
  return {
    day: (text) => dayNumber(readDate(text)?.key),
    label: (n) => formatDate(dayOfNumber(n), def.format ?? DEFAULT_DATE_FORMAT),
  };
}
