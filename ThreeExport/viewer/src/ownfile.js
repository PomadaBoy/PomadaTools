// Own parameters as an Excel file (CONTEXT.md, Own parameter), to use them in other models.
// The sheet "Own parameters" has a row for each one: Name, Kind, Unit (a number's), Values (a
// list's, separated by ";" or one per line) and Format (a date's): it can be written or changed
// by hand too. With values, the sheet "Values" has the Elements in the scene that have one, by
// Element key, Unique ID and Element ID (and File, with several), the way the value import reads a table (ownimport.js);
// a Part and an Area are there by their keys. The sheet "Zones" has the Zones' values, by name.
// Taken into a model through a preview (planParams): which are new, which are there already
// (a list gains the values it lacks), which cannot come (another kind there); all of it, the
// values too, one Undo step.

import { KIND_LABELS, DATE_FORMATS, cleanDef, valueText, formatNumber } from './ownparams.js';
import { readDate } from './dates.js';
import { planImport, applyImport, rowsDiffer } from './ownimport.js';
import { unitScale } from './units.js';
import { fold, plural } from './text.js';

const cellText = (v) => (v == null ? '' : String(v).trim());
const HEAD = ['Name', 'Kind', 'Unit', 'Values', 'Format'];
const HOW = 'Kind: Text, Number, Yes / No, List of values or Date. Values of a list: separated by ";" or one per line. ' +
  'Format of a date: yyyy-mm-dd, dd.mm.yyyy or yyyy/mm/dd; only a month: yyyy-mm, mm.yyyy or yyyy/mm.';

// ---------- writing ----------
/** A list's values in one cell: "; " between them, or one per line when a value has a ";". */
const listCell = (list) => list.join(list.some((v) => v.includes(';')) ? '\n' : '; ');
/** A number's column header carries its unit, as Quantities writes it: "Pour (m³)". */
const valueHeader = (def) => (def.kind === 'number' && def.unit ? `${def.name} (${def.unit})` : def.name);

/** A value as a cell: a number stays a number; a date in its format; yes / no as words. */
function valueCell(def, v) {
  if (v == null) return null;
  if (def.kind === 'number') {
    const places = (formatNumber(v).split('.')[1] ?? '').length;
    return { v, places: Math.min(6, places) };
  }
  return valueText(def, v);
}

/**
 * The workbook's sheets (for xlsx.js): the definitions, and with values: true the values of
 * `elements` ([{ key, id, uniqueId, file: its File's name when there are several }]: those in the
 * scene, Parts too) that have one, and of
 * `zones` ([{ key, name }]: the scene's Zones) that have one. title: the model.
 */
export function paramsBook(own, { title = '', elements = [], values = false, zones = [] } = {}) {
  const defs = own.defs;
  const head = (cells) => cells.map((v) => ({ v, style: 'head' }));
  const titled = (what) => [{ v: title ? `${what} – ${title}` : what, style: 'title' }];
  const sheets = [{
    name: 'Own parameters',
    rows: [
      titled('Own parameters'), [{ v: HOW, style: 'muted' }], [], head(HEAD),
      ...defs.map((d) => [d.name, KIND_LABELS[d.kind], d.kind === 'number' ? d.unit || null : null,
        d.kind === 'list' ? listCell(d.list) || null : null, d.kind === 'date' ? d.format : null]),
    ],
    widths: [26, 16, 10, 44, 14],
    freeze: 4,
  }];
  if (values) {
    const rows = [], files = elements.some((e) => e.file);
    for (const e of elements) {
      const cells = defs.map((d) => valueCell(d, own.get(e.key, d.name)));
      if (cells.every((c) => c == null)) continue;
      rows.push([e.key, e.uniqueId ?? null, e.id != null ? String(e.id) : null, ...(files ? [e.file ?? null] : []), ...cells]);
    }
    sheets.push({
      name: 'Values',
      rows: [
        titled('Own parameter values'), [{ v: 'Empty cells leave values as they are when imported.', style: 'muted' }], [],
        head(['Element key', 'Unique ID', 'Element ID', ...(files ? ['File'] : []), ...defs.map(valueHeader)]), ...rows,
      ],
      widths: [30, 40, 12, ...(files ? [24] : []), ...defs.map((d) => Math.min(30, Math.max(12, valueHeader(d).length + 2)))],
      freeze: 4,
    });
    const zoneRows = [];
    for (const z of zones) {
      const cells = defs.map((d) => valueCell(d, own.get(z.key, d.name)));
      if (cells.some((c) => c != null)) zoneRows.push([z.name, ...cells]);
    }
    if (zoneRows.length) {
      sheets.push({
        name: 'Zones',
        rows: [
          titled('Own parameter values of the Zones'), [{ v: 'A Part takes its Zone\'s value when it has none of its own.', style: 'muted' }], [],
          head(['Zone', ...defs.map(valueHeader)]), ...zoneRows,
        ],
        widths: [24, ...defs.map((d) => Math.min(30, Math.max(12, valueHeader(d).length + 2)))],
        freeze: 4,
      });
    }
  }
  return sheets;
}

// ---------- reading ----------
const squash = (s) => fold(s).replace(/\s+/g, '');
const KIND_WORDS = new Map([
  ...Object.entries(KIND_LABELS).flatMap(([k, label]) => [[k, k], [squash(label), k]]),
  ['yes/no', 'yesno'], ['list', 'list'],
]);
const KIND_LIST = Object.values(KIND_LABELS).join(', ');

/** The row of a sheet's header with all these names (any case) within its first rows, or -1. */
const headerRow = (rows, names) => rows.findIndex((r, i) => i < 30 && names.every((n) => r.some((c) => typeof c === 'string' && fold(c) === n)));

/**
 * A workbook's own parameters, if it is such a file (a sheet with Name and Kind columns), else
 * null. book: [{ name, rows }] (ownimport.js readBook). Returns { defs (cleaned, in order),
 * problems: [text] (rows that cannot be one), values: the rows of its Values sheet, or null,
 * zones: the rows of its Zones sheet, or null }.
 */
export function readParamsBook(book) {
  const sheet = book.find((s) => headerRow(s.rows, ['name', 'kind']) >= 0);
  if (!sheet) return null;
  const at = headerRow(sheet.rows, ['name', 'kind']);
  const col = (n) => sheet.rows[at].findIndex((c) => typeof c === 'string' && fold(c) === n);
  const [iName, iKind, iUnit, iValues, iFormat] = ['name', 'kind', 'unit', 'values', 'format'].map(col);
  const defs = [], problems = [];
  for (const row of sheet.rows.slice(at + 1)) {
    const name = cellText(row[iName]);
    if (!name) continue;
    const word = cellText(row[iKind]);
    const kind = KIND_WORDS.get(squash(word));
    if (!kind) { problems.push(`${name}: “${word}” is not a kind (${KIND_LIST})`); continue; }
    if (defs.some((d) => fold(d.name) === fold(name))) { problems.push(`${name}: twice in the file, the first one taken`); continue; }
    const spec = { name, kind };
    if (kind === 'number' && iUnit >= 0) spec.unit = cellText(row[iUnit]);
    if (kind === 'list' && iValues >= 0) {
      const text = cellText(row[iValues]);
      spec.list = text.split(text.includes('\n') ? '\n' : ';');
    }
    if (kind === 'date' && iFormat >= 0) {
      const f = cellText(row[iFormat]);
      spec.format = DATE_FORMATS.find((x) => x.id === fold(f))?.id ?? readDate(f)?.format;
    }
    const def = cleanDef(spec);
    if (def) defs.push(def);
    else problems.push(`${name}: not a parameter this page can make`);
  }
  const values = book.find((s) => s !== sheet && fold(s.name) === 'values') ?? null;
  const zones = book.find((s) => s !== sheet && fold(s.name) === 'zones') ?? null;
  return { defs, problems, values: values?.rows ?? null, zones: zones?.rows ?? null };
}

/**
 * The Zones sheet as a table of values by Element key, the way the value import reads one
 * (ownimport.js planImport): each Zone's name made its key in this model, keyOf(name) (null:
 * no Zone of that name here, so the row matches nothing). null without a Zone column.
 */
export function zoneTable(rows, keyOf) {
  const at = headerRow(rows, ['zone']);
  if (at < 0) return null;
  const c = rows[at].findIndex((x) => typeof x === 'string' && fold(x) === 'zone');
  return rows.slice(at).map((r, i) => {
    const out = [...r];
    if (i === 0) out[c] = 'Element key';
    else if (cellText(r[c])) out[c] = keyOf(cellText(r[c])) ?? `(no zone ${cellText(r[c])} here)`;
    return out;
  });
}

// ---------- taking them in ----------
/** Whether a Values column (its header, a number's with its unit) is the file's parameter def: "Date (planned)" is not Date. */
function isColumnOf(header, def) {
  const h = fold(header);
  return h === fold(def.name) || (def.kind === 'number' && !!def.unit && h === fold(`${def.name} (${def.unit})`));
}

/**
 * What the file's parameters would be in this model: { defs: [{ file (its definition),
 * action: 'new' | 'merge' | 'same' | 'skip', name (here), added (merge: list values), text }],
 * problems, values }. taken(name): a File has a parameter of that name.
 */
export function planParams(file, own, taken = () => false) {
  const defs = file.defs.map((fd) => {
    const here = own.def(fd.name);
    if (here) {
      if (here.kind !== fd.kind) return { file: fd, action: 'skip', name: here.name, added: [], text: `Skipped: here it is ${KIND_LABELS[here.kind]}` };
      if (fd.kind === 'list') {
        const added = fd.list.filter((v) => !here.list.some((x) => fold(x) === fold(v)));
        if (added.length) {
          return { file: fd, action: 'merge', name: here.name, added, text: `There already: adds ${plural(added.length, 'list value')} (${added.join(', ')})` };
        }
      }
      const scale = fd.kind === 'number' ? unitScale(fd.unit, here.unit) : 1;
      const differs = fd.kind === 'number' && (fd.unit ?? '') !== (here.unit ?? '')
        ? scale == null ? ` (in ${here.unit} here: its values, in ${fd.unit}, stay out)` : scale !== 1 ? ` (its values turned from ${fd.unit} into ${here.unit})` : ` (its unit here: ${here.unit || 'none'})`
        : fd.kind === 'date' && fd.format !== here.format ? ` (written as ${DATE_FORMATS.find((f) => f.id === here.format)?.label} here)` : '';
      return { file: fd, action: 'same', name: here.name, added: [], text: `There already${differs}` };
    }
    if (taken(fd.name)) {
      const c = own.check(fd.name, taken);
      return { file: fd, action: 'new', name: c.suggest, added: [], text: `A file has “${fd.name}”: becomes “${c.suggest}”` };
    }
    return { file: fd, action: 'new', name: fd.name, added: [], text: 'New' };
  });
  return { defs, problems: file.problems ?? [], values: file.values ?? null, zones: file.zones ?? null };
}

/** The file's tables of values against this model: the Values sheet, the Zones sheet (zoneKeyOf: a Zone's key by name). */
function valuePlans(plan, index, own, zoneKeyOf, taken = () => false) {
  const out = [];
  if (plan.values) out.push({ what: 'values', vp: planImport(plan.values, index, own, taken) });
  const zones = plan.zones && zoneKeyOf ? zoneTable(plan.zones, zoneKeyOf) : null;
  if (zones) out.push({ what: 'zones', vp: planImport(zones, index, own, taken) });
  return out.filter((x) => !x.vp.error);
}

/**
 * The file's values against this model's Elements (index: ownimport.js sceneIndex, with the
 * Zones' keys): rows matched, matching none or unclear (unclearBy: by which ID), and how many
 * values each parameter has in matched rows; twice: how many Elements have several rows that differ
 * (rowsDiffer); zones: the same for the Zones sheet ({ matched, notFound, twice }), or null.
 * zoneKeyOf(name): the key of this model's Zone of that name, or null. null when the file has
 * no values.
 */
export function previewValues(plan, index, own, { zoneKeyOf = null } = {}) {
  const plans = valuePlans(plan, index, own, zoneKeyOf);
  if (!plans.length) return null;
  const counts = plan.defs.map((d) => plans.reduce((n, { vp }) =>
    n + vp.columns.filter((c) => isColumnOf(c.header, d.file)).reduce((k, c) => k + c.values, 0), 0));
  const twice = (vp) => rowsDiffer(vp, vp.columns.filter((c) => plan.defs.some((d) => d.action !== 'skip' && isColumnOf(c.header, d.file))));
  const values = plans.find((x) => x.what === 'values')?.vp;
  const zones = plans.find((x) => x.what === 'zones')?.vp;
  return {
    matched: values?.matched.length ?? 0, notFound: values?.notFound ?? 0, unclear: values?.unclear ?? 0, unclearBy: values?.unclearBy ?? {}, twice: values ? twice(values) : 0, counts,
    zones: zones ? { matched: zones.matched.length, notFound: zones.notFound, twice: twice(zones) } : null,
  };
}

/**
 * Takes the file's parameters in: those with take[i], and with values: true their values on
 * the Elements of index, and on its Zones (zoneKeyOf, as previewValues). Returns { step (one,
 * for Undo; null when nothing changed), names, values (how many set), errors }.
 */
export function applyParams(plan, take, { index = null, values = false, zoneKeyOf = null } = {}, own, taken = () => false, source = 'the file') {
  const steps = [], names = [], errors = [];
  plan.defs.forEach((d, i) => {
    if (!take[i] || d.action === 'skip') return;
    if (d.action === 'new') {
      const r = own.define({ ...d.file, name: d.name }, taken);
      if (r.error) { errors.push(`${d.file.name}: ${r.error}`); return; }
      steps.push(r.step);
      names.push(d.name);
    } else if (d.action === 'merge') {
      const here = own.def(d.name);
      steps.push(own.update(d.name, { list: [...here.list, ...d.added] }).step);
      names.push(d.name);
    }
  });
  let count = 0;
  if (values && index) {
    for (const { vp } of valuePlans(plan, index, own, zoneKeyOf, taken)) {
      const choices = vp.columns.map((c) => {
        const i = plan.defs.findIndex((d) => isColumnOf(c.header, d.file));
        const d = plan.defs[i];
        return d && take[i] && d.action !== 'skip' && own.def(d.name) ? { ...c, action: 'existing', name: d.name } : { ...c, action: 'skip' };
      });
      const r = applyImport(vp, choices, own, taken, source);
      errors.push(...r.errors, ...r.columns.filter((c) => c.unread).map((c) => `${plural(c.unread, 'value')} in ${c.name} could not be read: left out`));
      if (r.step) {
        steps.push(r.step);
        count += r.values;
        for (const c of r.columns) if (c.set && !names.includes(c.name)) names.push(c.name);
      }
    }
  }
  if (!steps.length) return { step: null, names, values: 0, errors };
  const text = `Imported ${plural(names.length, 'own parameter')} (${names.join(', ')})${count ? ` and ${plural(count, 'value')}` : ''} from ${source}`;
  return { step: { kind: 'batch', steps, text }, names, values: count, errors };
}
