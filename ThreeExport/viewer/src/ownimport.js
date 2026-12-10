// Importing Own parameter values from a spreadsheet (ownparams.js; CONTEXT.md, Own parameter):
// an Excel workbook (.xlsx, its first sheet) or a CSV file, read here with no library, so it
// works offline. The table's header row is the first one with an ID column (a Quantities
// export has a title block above it). Each row is matched to an Element by, in this order:
//   Element key            "m1/<UniqueId>", exact
//   Unique ID / GlobalId   when one Element in the scene has it
//   Element ID             when one Element in the scene has it (two Revit files may share one)
// Rows matching nothing are counted as not found; rows whose ID more than one Element has, as
// unclear. Every other column can go into an Own parameter: one of the same name (a number's
// header may carry its unit, "Pour (m³)", as Quantities writes it), or a new one with its kind
// guessed from the values. Empty cells leave values as they are. All of it is one Undo step.

import { parseValue } from './ownparams.js';
import { readDate, excelDay, DEFAULT_DATE_FORMAT } from './dates.js';

// ---------- reading the file ----------
const td = new TextDecoder();

/** The table of a .csv or .xlsx file: rows of cells (string, number, boolean or null). */
export async function readTable(name, bytes) {
  const ext = String(name).split('.').pop().toLowerCase();
  if (ext === 'xlsx') return readXlsx(bytes);
  if (ext === 'csv' || ext === 'txt') return parseCsv(td.decode(bytes));
  throw new Error('Pick an Excel workbook (.xlsx) or a CSV file');
}

/** CSV: the separator is the one of ; , or tab the first line uses most; quotes as Excel writes them. */
export function parseCsv(text) {
  const s = String(text).replace(/^﻿/, '');
  const first = s.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, '');
  const sep = [';', ',', '\t'].map((c) => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cell = '', quoted = false, i = 0;
  const end = () => { row.push(cell); cell = ''; };
  while (i < s.length) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i += 2; continue; }
      if (c === '"') { quoted = false; i++; continue; }
      cell += c; i++; continue;
    }
    if (c === '"' && cell === '') { quoted = true; i++; continue; }
    if (c === sep) { end(); i++; continue; }
    if (c === '\r' || c === '\n') {
      end(); rows.push(row); row = [];
      i += c === '\r' && s[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    cell += c; i++;
  }
  if (cell !== '' || row.length) { end(); rows.push(row); }
  return rows.map((r) => r.map((v) => (v === '' ? null : v)));
}

/** The files of a zip archive: name -> bytes (stored or deflated). */
export async function unzip(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('This is not an Excel workbook (.xlsx)');
  const count = dv.getUint16(eocd + 10, true);
  let at = dv.getUint32(eocd + 16, true);
  const out = new Map();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(at, true) !== 0x02014b50) throw new Error('The workbook is damaged');
    const method = dv.getUint16(at + 10, true), size = dv.getUint32(at + 20, true);
    const nameLen = dv.getUint16(at + 28, true), extra = dv.getUint16(at + 30, true), comment = dv.getUint16(at + 32, true);
    const local = dv.getUint32(at + 42, true);
    const name = td.decode(b.subarray(at + 46, at + 46 + nameLen));
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = b.subarray(start, start + size);
    out.set(name, { method, data });
    at += 46 + nameLen + extra + comment;
  }
  return {
    has: (name) => out.has(name),
    async text(name) {
      const f = out.get(name);
      if (!f) return null;
      if (f.method === 0) return td.decode(f.data);
      if (f.method !== 8) throw new Error('The workbook is packed in a way this page cannot read');
      return new Response(new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    },
  };
}

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const xmlText = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#'
  ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
  : XML_ENTITIES[e] ?? m));
const attr = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? null;
/** The text of a shared string or an inline string: its <t> runs, without phonetic hints. */
const runs = (xml) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => xmlText(m[1])).join('');
const DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

/** The first sheet of an .xlsx as rows of cells; a date cell becomes "YYYY-MM-DD". */
export async function readXlsx(bytes) {
  return (await readXlsxBook(bytes))[0].rows;
}

/** A file's sheets, [{ name, rows }]: every sheet of an .xlsx in its order, a CSV as one. */
export async function readBook(name, bytes) {
  const ext = String(name).split('.').pop().toLowerCase();
  if (ext === 'xlsx') return readXlsxBook(bytes);
  return [{ name: String(name), rows: await readTable(name, bytes) }];
}

/** Every sheet of an .xlsx, in the workbook's order: [{ name, rows }]. */
export async function readXlsxBook(bytes) {
  const z = await unzip(bytes);
  const workbook = await z.text('xl/workbook.xml');
  if (workbook == null) throw new Error('This is not an Excel workbook (.xlsx)');
  const rels = [...((await z.text('xl/_rels/workbook.xml.rels')) ?? '').matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]);
  const list = [...workbook.matchAll(/<sheet\b[^>]*>/g)].map((m, i) => {
    const rel = rels.find((t) => attr(t, 'Id') === attr(m[0], 'r:id'));
    const target = rel ? attr(rel, 'Target') : `worksheets/sheet${i + 1}.xml`;
    return { name: xmlText(attr(m[0], 'name') ?? `Sheet${i + 1}`), path: target.startsWith('/') ? target.slice(1) : `xl/${target}` };
  });
  if (!list.length) throw new Error('The workbook has no sheet');
  const shared = [...((await z.text('xl/sharedStrings.xml')) ?? '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => runs(m[1]));
  // which cell styles are dates: built-in date formats, or own ones with d, m or y outside quotes
  const styles = (await z.text('xl/styles.xml')) ?? '';
  const custom = new Map([...styles.matchAll(/<numFmt\b[^>]*>/g)].map((m) => [Number(attr(m[0], 'numFmtId')), xmlText(attr(m[0], 'formatCode') ?? '')]));
  const isDateFormat = (id) => DATE_FORMATS.has(id) || (custom.has(id) && /[dmy]/i.test(custom.get(id).replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')));
  const xfs = (styles.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? '').match(/<xf\b[^>]*>/g) ?? [];
  const dateStyle = xfs.map((x) => isDateFormat(Number(attr(x, 'numFmtId') ?? 0)));

  const book = [];
  for (const { name, path } of list) {
    const sheet = await z.text(path);
    if (sheet != null) book.push({ name, rows: sheetRows(sheet, shared, dateStyle) });
  }
  if (!book.length) throw new Error('The workbook has no sheet');
  return book;
}

/** A sheet's XML as rows of cells. */
function sheetRows(sheet, shared, dateStyle) {
  const rows = [];
  for (const rm of sheet.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const r = Number(attr(rm[1], 'r') ?? rows.length + 1) - 1;
    const row = [];
    for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(cm[1], 'r'), t = attr(cm[1], 't'), s = Number(attr(cm[1], 's') ?? 0);
      const col = ref ? [...ref.replace(/\d+$/, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : row.length;
      const body = cm[2] ?? '';
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let value = null;
      if (t === 's') value = v != null ? shared[Number(v)] ?? null : null;
      else if (t === 'inlineStr') value = runs(body);
      else if (t === 'str') value = v != null ? xmlText(v) : null;
      else if (t === 'b') value = v === '1';
      else if (t === 'e') value = null;
      else if (v != null) {
        const n = Number(v);
        value = Number.isFinite(n) ? (dateStyle[s] ? excelDay(n) : n) : xmlText(v);
      }
      row[col] = value === '' ? null : value;
    }
    rows[r] = Array.from(row, (x) => x ?? null);
  }
  return Array.from(rows, (r) => r ?? []);
}

// ---------- matching rows to Elements ----------
const fold = (s) => String(s ?? '').trim().toLocaleLowerCase();
const ID_HEADERS = {
  key: ['element key'],
  unique: ['unique id', 'uniqueid', 'globalid', 'global id', 'ifc globalid', 'guid'],
  id: ['element id', 'elementid', 'id', 'revit id'],
};
const idKind = (h) => Object.keys(ID_HEADERS).find((k) => ID_HEADERS[k].includes(fold(h))) ?? null;
/** Headers that are a Quantities table's own, never a parameter. */
const NOT_PARAMETERS = new Set(['count']);

/**
 * The scene's Elements by their IDs, to match rows. elements: [{ key, id, uniqueId }].
 */
export function sceneIndex(elements) {
  const keys = new Set(), unique = new Map(), ids = new Map();
  const add = (m, k, key) => { if (k == null || k === '') return; const s = fold(k); if (!m.has(s)) m.set(s, []); m.get(s).push(key); };
  for (const e of elements) {
    keys.add(e.key);
    add(unique, e.uniqueId, e.key);
    add(ids, e.id, e.key);
  }
  return { keys, unique, ids };
}

/** A cell as text, for IDs and headers (a number ID as written: 843064, not 843064.0). */
const cellText = (v) => (v == null ? '' : typeof v === 'number' ? String(v) : String(v).trim());

/**
 * What a table would import: rows matched to Element keys and the columns it could take.
 *   index  sceneIndex(...)
 *   own    the OwnParams; taken(name): a file's parameter (such a column is left out)
 * Returns { header (row number), matched: [{ key, row }], notFound, unclear,
 *   columns: [{ header, col, action: 'existing' | 'new' | 'skip', name, kind, unit, reason, values }] }
 * or { error }.
 */
export function planImport(rows, index, own, taken = () => false) {
  const at = rows.findIndex((r, i) => i < 50 && r.some((c) => typeof c === 'string' && idKind(c)));
  if (at < 0) return { error: 'The table needs an ID column: Element key, Unique ID (or GlobalId), or Element ID' };
  const head = rows[at];
  const idCols = [];
  head.forEach((h, c) => { const k = typeof h === 'string' ? idKind(h) : null; if (k) idCols.push({ c, k }); });
  const order = ['key', 'unique', 'id'];
  idCols.sort((a, b) => order.indexOf(a.k) - order.indexOf(b.k));

  const matched = [];
  let notFound = 0, unclear = 0;
  for (const row of rows.slice(at + 1)) {
    const first = idCols.find(({ c }) => cellText(row[c]) !== '');
    if (!first) continue;   // no ID: a total, an empty line
    const v = cellText(row[first.c]);
    if (fold(v) === 'total') continue;   // a Quantities subtotal
    const found = first.k === 'key' ? (index.keys.has(v) ? [v] : []) : (first.k === 'unique' ? index.unique : index.ids).get(fold(v)) ?? [];
    if (found.length === 1) matched.push({ key: found[0], row });
    else if (found.length) unclear++;
    else notFound++;
  }

  const columns = [];
  head.forEach((h, c) => {
    const header = cellText(h);
    if (!header || idCols.some((x) => x.c === c) || NOT_PARAMETERS.has(fold(header))) return;
    const values = matched.map((m) => m.row[c]).filter((v) => v != null && v !== '');
    const withUnit = header.match(/^(.+?) \(([^()]+)\)$/);
    const base = withUnit ? withUnit[1] : null;
    const col = { header, col: c, values: values.length };
    const existing = own.def(header) ?? (base ? own.def(base) : null);
    // a date column's format: as the table writes its dates (kept for a column made a date in the preview)
    col.format = guessDateFormat(values);
    if (existing) Object.assign(col, { action: 'existing', name: existing.name, kind: existing.kind, unit: existing.unit ?? '', format: existing.format ?? col.format });
    else if (taken(header) || (base && taken(base))) Object.assign(col, { action: 'skip', name: header, kind: 'text', unit: '', reason: 'a file has this parameter' });
    else {
      const kind = guessKind(values);
      Object.assign(col, kind === 'number' && base
        ? { action: 'new', name: base, kind, unit: withUnit[2] }
        : { action: 'new', name: header, kind, unit: '' });
      if (!values.length) Object.assign(col, { action: 'skip', reason: 'no values' });
    }
    columns.push(col);
  });
  return { header: at, matched, notFound, unclear, columns };
}

const YESNO = new Set(['yes', 'no', 'y', 'n', 'true', 'false', 'da', 'ne']);
/** The kind a new parameter would have from its values: yes / no, date (12.2026 too), number, else text. */
export function guessKind(values) {
  const vs = values.filter((v) => v != null && v !== '');
  if (!vs.length) return 'text';
  if (vs.every((v) => typeof v === 'boolean' || (typeof v === 'string' && YESNO.has(fold(v))))) return 'yesno';
  if (vs.every((v) => typeof v === 'string' && readDate(v, true))) return 'date';
  const num = { kind: 'number', unit: '' };
  if (vs.every((v) => typeof v === 'number' || parseValue(num, v).value != null)) return 'number';
  return 'text';
}

/**
 * The format a date column is written in (dates.js): only months, the way the first is written;
 * else a day, the way the first day is written (a date cell of Excel: 2026-12-10).
 */
export function guessDateFormat(values) {
  const read = values.map((v) => (typeof v === 'string' ? readDate(v) : null)).filter(Boolean);
  if (!read.length) return DEFAULT_DATE_FORMAT;
  if (read.every((r) => r.key.length === 7)) return read[0].format;
  return read.find((r) => r.key.length === 10).format;
}

/**
 * Imports the plan's matched rows into Own parameters. choices: the plan's columns, as the reader
 * left them ({ action, name, kind, unit } each). A list's values are the column's, in the order
 * met. Returns { step (one, for Undo), values, columns: [{ name, set, unread }], errors: [text] }.
 */
export function applyImport(plan, choices, own, taken = () => false, source = 'the table') {
  const steps = [], errors = [], report = [];
  let total = 0;
  choices.forEach((ch) => {
    if (ch.action === 'skip') return;
    if (ch.action === 'new' && !own.def(ch.name)) {
      const list = ch.kind === 'list' ? [...new Set(plan.matched.map((m) => m.row[ch.col]).filter((v) => v != null && v !== '').map((v) => String(v).trim()))] : [];
      const r = own.define({ name: ch.name, kind: ch.kind, unit: ch.unit, list, format: ch.format }, taken);
      if (r.error) { errors.push(`${ch.header}: ${r.error}`); return; }
      steps.push(r.step);
    }
    const def = own.def(ch.name);
    if (!def) return;
    const byValue = new Map();
    let unread = 0;
    for (const { key, row } of plan.matched) {
      const v = row[ch.col];
      if (v == null || v === '') continue;
      let r = parseValue(def, v);
      if (r.add != null) r = { value: r.add };
      if (r.error || r.value == null) { unread++; continue; }
      const k = typeof r.value === 'string' ? `s${r.value}` : `${typeof r.value}${r.value}`;
      if (!byValue.has(k)) byValue.set(k, { value: r.value, keys: [] });
      byValue.get(k).keys.push(key);
    }
    let set = 0;
    for (const { value, keys } of byValue.values()) {
      const s = own.set(keys, def.name, value);
      if (s) { steps.push(s); set += s.count; }
    }
    total += set;
    report.push({ name: def.name, set, unread });
  });
  const names = report.map((r) => r.name);
  const step = steps.length ? { kind: 'batch', steps, text: `Imported ${total} value${total === 1 ? '' : 's'} into ${names.join(', ')} from ${source}` } : null;
  return { step, values: total, columns: report, errors };
}
