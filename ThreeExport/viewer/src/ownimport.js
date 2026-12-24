// Importing Own parameter values from a spreadsheet (ownparams.js; CONTEXT.md, Own parameter):
// an Excel workbook (.xlsx, its first sheet) or a CSV file, read here with no library, so it
// works offline. The table's header row is the first one with an ID column (a Quantities
// export has a title block above it). Each row is matched to an Element by, in this order:
//   Element key            "m1/<UniqueId>", exact; else the one that is so but for the File's m1
//   Unique ID / GlobalId   when one Element in the scene has it (a GlobalId as it is written: aB is
//                          not Ab); a Part's or an Area's, as Quantities writes it, is its key
//   Element ID             where a row has neither, when one Element in the scene has it (two Revit
//                          files may share one)
// A File column says which File's Element it is, when one of that name is in the scene: two Versions
// of a File have the same IDs, and their entries (m1, m2) go by the order they were opened in.
// Rows matching nothing are counted as not found; rows whose ID more than one Element has, as
// unclear (needsKey: Quantities then writes the Element key and the File too). Every
// other column can go into an Own parameter: one of the same name (a number's header may carry its
// unit, "Pour (m³)", as Quantities writes it: values in another unit than the parameter's are
// turned into it), or a new one with its kind guessed from the values. Empty cells leave values as
// they are. All of it is one Undo step.

import { parseValue, formatNumber } from './ownparams.js';
import { readDate, excelDay, DEFAULT_DATE_FORMAT } from './dates.js';
import { isUnit, unitScale, typed } from './units.js';
import { fileOfKey } from './keys.js';
import { fold } from './text.js';

// ---------- reading the file ----------
const td = new TextDecoder();

/** The table of a .csv or .xlsx file: rows of cells (string, number, boolean or null). */
export async function readTable(name, bytes) {
  const ext = String(name).split('.').pop().toLowerCase();
  if (ext === 'xlsx') return readXlsx(bytes);
  if (ext === 'csv' || ext === 'txt') return parseCsv(decodeText(bytes).text);
  throw new Error('Pick an Excel workbook (.xlsx) or a CSV file');
}

/**
 * A text file's text, and what it was read as: UTF-8, UTF-16 where it says so, else the code page
 * Excel's plain CSV has in Central Europe (č ć š ž đ), as nothing else in it is said.
 */
export function decodeText(bytes) {
  const [a, b] = bytes;
  if (a === 0xff && b === 0xfe) return { text: new TextDecoder('utf-16le').decode(bytes), as: 'UTF-16' };
  if (a === 0xfe && b === 0xff) return { text: new TextDecoder('utf-16be').decode(bytes), as: 'UTF-16' };
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), as: 'UTF-8' }; } catch { return { text: new TextDecoder('windows-1250').decode(bytes), as: 'Windows-1250' }; }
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
/** Excel's built-in number formats that are dates, and those that are percents. */
const EXCEL_DATES = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]), EXCEL_PERCENTS = new Set([9, 10]);

/** The first sheet of an .xlsx as rows of cells; a date cell becomes "YYYY-MM-DD", one shown as 50% (0.5 in the file) "50%". */
export async function readXlsx(bytes) {
  return (await readXlsxBook(bytes))[0].rows;
}

/** A file's sheets, [{ name, rows }]: every sheet of an .xlsx in its order, a CSV as one, with what it was read as (decodeText). */
export async function readBook(name, bytes) {
  const ext = String(name).split('.').pop().toLowerCase();
  if (ext === 'xlsx') return readXlsxBook(bytes);
  return [{ name: String(name), rows: await readTable(name, bytes), as: decodeText(bytes).as }];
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
  // which cell styles are dates: built-in date formats, or own ones with d, m or y outside quotes; which percents
  const styles = (await z.text('xl/styles.xml')) ?? '';
  const custom = new Map([...styles.matchAll(/<numFmt\b[^>]*>/g)].map((m) => [Number(attr(m[0], 'numFmtId')), xmlText(attr(m[0], 'formatCode') ?? '')]));
  const signs = (id) => (custom.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
  const shownAs = (id) => (EXCEL_DATES.has(id) || /[dmy]/i.test(signs(id)) ? 'date' : EXCEL_PERCENTS.has(id) || signs(id).includes('%') ? 'percent' : '');
  const xfs = (styles.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? '').match(/<xf\b[^>]*>/g) ?? [];
  const styled = xfs.map((x) => shownAs(Number(attr(x, 'numFmtId') ?? 0)));

  const book = [];
  for (const { name, path } of list) {
    const sheet = await z.text(path);
    if (sheet != null) book.push({ name, rows: sheetRows(sheet, shared, styled) });
  }
  if (!book.length) throw new Error('The workbook has no sheet');
  return book;
}

/** A sheet's XML as rows of cells. */
function sheetRows(sheet, shared, styled) {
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
        value = !Number.isFinite(n) ? xmlText(v) : styled[s] === 'date' ? excelDay(n) : styled[s] === 'percent' ? `${Number((n * 100).toPrecision(12))}%` : n;
      }
      row[col] = value === '' ? null : value;
    }
    rows[r] = Array.from(row, (x) => x ?? null);
  }
  return Array.from(rows, (r) => r ?? []);
}

// ---------- matching rows to Elements ----------
const ID_HEADERS = {
  key: ['element key'],
  unique: ['unique id', 'uniqueid', 'globalid', 'global id', 'ifc globalid', 'guid'],
  id: ['element id', 'elementid', 'id', 'revit id'],
};
const idKind = (h) => Object.keys(ID_HEADERS).find((k) => ID_HEADERS[k].includes(fold(h))) ?? null;
/** Headers that are a Quantities table's own, never a parameter. */
const NOT_PARAMETERS = new Set(['count']);

/** A key without its File's entry: "m1/<UniqueId>" -> "<UniqueId>". */
const inFile = (key) => String(key).replace(/^[^/]*\//, '');
/** An ID to compare: any case, but an IFC GlobalId's, whose capitals tell elements apart. */
const idText = (v) => { const s = String(v ?? '').trim(); return /^[0-3][0-9A-Za-z_$]{21}$/.test(s) ? s : s.toLocaleLowerCase(); };

/**
 * The scene's Elements by their IDs, to match rows. elements: [{ key, id, uniqueId, file: its File's
 * name }]; a Part, an Area or a Zone has its key only, which is its Unique ID in a Quantities table too.
 */
export function sceneIndex(elements) {
  const keys = new Set(), within = new Map(), unique = new Map(), ids = new Map(), files = new Map();   // files: name -> entry
  const add = (m, k, key) => { if (k == null || k === '') return; if (!m.has(k)) m.set(k, []); m.get(k).push(key); };
  for (const e of elements) {
    keys.add(e.key);
    add(within, inFile(e.key), e.key);
    add(unique, idText(e.uniqueId), e.key);
    add(ids, idText(e.id), e.key);
    if (e.file) files.set(fold(e.file), fileOfKey(e.key));
  }
  return { keys, within, unique, ids, files };
}
/** The Elements a row's ID cells name: { keys, by: the kind of ID that names them }, by the first of them that names any. of(kind): a kind's cell as text; of('file'): the File's name, which tells Elements of the same ID apart. */
function namedBy(of, index) {
  const [key, unique, id] = ['key', 'unique', 'id'].map(of);
  const file = index.files.get(fold(of('file')));
  const inNamed = (k) => (file && k.includes('/') && index.keys.has(`${file}/${inFile(k)}`) ? [`${file}/${inFile(k)}`] : null);
  const byKey = (k) => inNamed(k) ?? (index.keys.has(k) ? [k] : k.includes('/') ? index.within.get(inFile(k)) ?? [] : []);
  const byId = (map, v) => { const all = map.get(idText(v)), those = all?.filter((k) => fileOfKey(k) === file); return those?.length ? those : all; };
  if (key) {
    const found = byKey(key);
    // (a Part's or an Area's row has its Element's Unique ID beside its own key)
    if (found.length || /[~#]/.test(key) || !unique) return { keys: found, by: 'key' };
    return { keys: byId(index.unique, unique) ?? [], by: 'unique' };
  }
  if (unique) return { keys: inNamed(unique) ?? byId(index.unique, unique) ?? byKey(unique), by: 'unique' };
  return { keys: id ? byId(index.ids, id) ?? [] : [], by: 'id' };
}
/**
 * Whether a row with these IDs could not be told from another Element's, so that it needs its Element
 * key: two Versions of a File in the scene, a link placed twice.
 */
export const needsKey = (index, { id, uniqueId }) => namedBy((k) => ({ unique: cellText(uniqueId), id: cellText(id) })[k] ?? '', index).keys.length > 1;

/** A cell as text, for IDs and headers (a number ID as written: 843064, not 843064.0). */
const cellText = (v) => (v == null ? '' : typeof v === 'number' ? String(v) : String(v).trim());

/**
 * What a table would import: rows matched to Element keys and the columns it could take.
 *   index  sceneIndex(...)
 *   own    the OwnParams; taken(name): a file's parameter (such a column is left out)
 * Returns { header (row number), matched: [{ key, row }], notFound, unclear, unclearBy: { key, unique,
 *   id } (how many of those by which ID),
 *   columns: [{ header, col, action: 'existing' | 'new' | 'skip', name, kind, unit, from (the unit in
 *   its header), reason, values }] }
 * or { error }.
 */
export function planImport(rows, index, own, taken = () => false) {
  const at = rows.findIndex((r, i) => i < 50 && r.some((c) => typeof c === 'string' && idKind(c)));
  if (at < 0) return { error: 'The table needs an ID column: Element key, Unique ID (or GlobalId), or Element ID' };
  const head = rows[at];
  const idCols = [];
  head.forEach((h, c) => { const k = typeof h === 'string' ? idKind(h) : null; if (k) idCols.push({ c, k }); });
  const fileAt = head.findIndex((h) => typeof h === 'string' && fold(h) === 'file');
  const matched = [];
  const unclearBy = { key: 0, unique: 0, id: 0 };
  let notFound = 0, unclear = 0;
  for (const row of rows.slice(at + 1)) {
    const cells = idCols.map(({ c, k }) => ({ k, v: cellText(row[c]) })).filter(({ v }) => v !== '');
    if (!cells.length || cells.some(({ v }) => fold(v) === 'total')) continue;   // no ID: an empty line; a Quantities total
    const { keys, by } = namedBy((k) => (k === 'file' ? cellText(row[fileAt]) : cells.find((x) => x.k === k)?.v ?? ''), index);
    if (keys.length === 1) matched.push({ key: keys[0], row });
    else if (keys.length) { unclear++; unclearBy[by]++; }
    else notFound++;
  }

  const columns = [];
  head.forEach((h, c) => {
    const header = cellText(h);
    if (!header || idCols.some((x) => x.c === c) || NOT_PARAMETERS.has(fold(header))) return;
    const values = matched.map((m) => m.row[c]).filter((v) => v != null && v !== '');
    // a unit in brackets is one, or the one its parameter has here; "Date (planned)" is a name
    const [, before, inside] = header.match(/^(.+?) \(([^()]+)\)$/) ?? [], mine = before && own.def(before);
    const base = before && (isUnit(inside) || (mine?.unit && fold(mine.unit) === fold(inside))) ? before : null;
    const col = { header, col: c, values: values.length, from: base ? inside : '' };
    const existing = own.def(header) ?? (base ? mine : null);
    // a date column's format: as the table writes its dates (kept for a column made a date in the preview)
    col.format = guessDateFormat(values);
    if (existing) {
      Object.assign(col, { action: 'existing', name: existing.name, kind: existing.kind, unit: existing.unit ?? '', format: existing.format ?? col.format });
      if (existing.kind === 'number' && unitScale(col.from, existing.unit) == null) Object.assign(col, { action: 'skip', reason: `in ${col.from}, which can't be turned into ${existing.unit}` });
    }
    else if (c === fileAt && idCols.some((x) => x.k === 'key')) Object.assign(col, { action: 'skip', name: header, kind: 'text', unit: '', reason: 'says which file the element is in' });
    else if (taken(header) || (base && taken(base))) Object.assign(col, { action: 'skip', name: header, kind: 'text', unit: '', reason: 'a file has this parameter' });
    else {
      const kind = guessKind(values);
      Object.assign(col, kind === 'number' && base
        ? { action: 'new', name: base, kind, unit: inside }
        : { action: 'new', name: header, kind, unit: kind === 'number' && values.every((v) => /%\s*$/.test(String(v))) ? '%' : '' });
      if (!values.length) Object.assign(col, { action: 'skip', reason: 'no values' });
    }
    columns.push(col);
  });
  return { header: at, matched, notFound, unclear, unclearBy, columns };
}

/** How many Elements have several of the plan's rows with different values in one of these columns: applyImport takes the last row's. */
export function rowsDiffer(plan, columns) {
  const seen = new Map(), out = new Set();
  for (const { key, row } of plan.matched) {
    for (const { col } of columns) {
      const v = fold(cellText(row[col])), at = `${col} ${key}`;
      if (!v) continue;
      if (seen.has(at) && seen.get(at) !== v) out.add(key);
      seen.set(at, v);
    }
  }
  return out.size;
}

const YESNO = new Set(['yes', 'no', 'y', 'n', 'true', 'false', 'da', 'ne']);
/** The kind a new parameter would have from its values: yes / no, date (12.2026 too), number, else text (codes such as 0012 too). */
export function guessKind(values) {
  const vs = values.filter((v) => v != null && v !== '');
  if (!vs.length) return 'text';
  if (vs.every((v) => typeof v === 'boolean' || (typeof v === 'string' && YESNO.has(fold(v))))) return 'yesno';
  if (vs.every((v) => typeof v === 'string' && readDate(v, true))) return 'date';
  if (vs.some((v) => typeof v === 'string' && /^\s*0\d/.test(v))) return 'text';
  // (one with two marks, "1,234.5", is a number too, though it is refused: readsAs says so; "1." numbers a list)
  const isNumber = (v) => { const t = typed(v); return (t.value != null || t.write) && !/[.,]\s*$/.test(v) && (!t.unit || t.unit === '%'); };
  if (vs.every((v) => typeof v === 'number' || (typeof v === 'string' && isNumber(v)))) return 'number';
  return 'text';
}

/** A text such as "1,500": its mark, which may be a decimal sign or set thousands apart; undefined for any other. */
const eitherMark = (v) => (typeof v === 'string' ? /^\s*[-+−]?[1-9]\d{0,2}([.,])\d{3}(?![\d.,])/.exec(v)?.[1] : undefined);
/**
 * How a column's cells are read into a number of def (from: the column's unit), each as a typed one:
 * a point or a comma is the decimal sign. But a cell with two marks ("1,234.5") says that in its column
 * the first one sets thousands apart, as Excel writes a CSV of cells shown so: "1,500" is refused there too.
 */
function numberReader(values, def, from) {
  const apart = new Set(values.map((v) => (typeof v === 'string' && typed(v).write ? /[.,]/.exec(v)[0] : null)));
  return (v) => {
    if (!apart.has(eitherMark(v) ?? '')) return parseValue(def, v, from);
    const { value } = typed(v), whole = formatNumber(value * 1000), one = formatNumber(value);
    return { error: `It can be ${whole} or ${one}. Write ${whole} or ${one}` };
  };
}
const filled = (v) => v != null && v !== '';
/**
 * What the preview says of a column that goes into a number (choice, as planImport has it): how many of
 * its cells can't be read, one such and why; like: ["1,500", "1.5"], one that is read by the rule though its table may
 * mean 1500, when no cell of the column tells. null for any other kind.
 */
export function readsAs(plan, choice) {
  if (choice.kind !== 'number' || choice.action === 'skip') return null;
  const values = plan.matched.map((m) => m.row[choice.col]).filter(filled), read = numberReader(values, { kind: 'number', unit: choice.unit ?? '' }, choice.from);
  const bad = values.filter((v) => read(v).error), such = bad[0] ?? null;
  const marked = bad.length ? [] : values.filter((v) => typeof v === 'string' && /[.,]/.test(v)), t = marked.length && marked.every(eitherMark) ? typed(marked[0]) : null;
  return {
    unread: bad.length, such: such && String(such).trim(), why: such ? read(such).error : '',
    like: t && [marked[0].trim(), `${formatNumber(t.value)}${t.unit && ` ${t.unit}`}`],
  };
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
 * left them ({ action, name, kind, unit, from } each): numbers in another unit (from) than the
 * parameter's are turned into it. A list's values are the column's, in the order met. Of several rows for
 * one Element the last with a value counts (rowsDiffer says how many differ). Returns { step (one, for Undo), values, columns: [{ name, set, unread }], errors: [text] }.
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
    const scale = def.kind === 'number' ? unitScale(ch.from, def.unit) : 1;
    if (scale == null) { errors.push(`${ch.header}: ${ch.from} can't be turned into ${def.unit}`); return; }
    const valueOf = new Map(), byValue = new Map();
    const read = def.kind === 'number' ? numberReader(plan.matched.map((m) => m.row[ch.col]), def, ch.from) : (v) => parseValue(def, v);
    let unread = 0;
    for (const { key, row } of plan.matched) {
      const v = row[ch.col];
      if (v == null || v === '') continue;
      let r = read(v);
      if (r.add != null) r = { value: r.add };
      if (r.error || r.value == null) { unread++; continue; }
      if (scale !== 1 && typeof v === 'number') r = { value: Number((r.value * scale).toPrecision(12)) };
      valueOf.set(key, r.value);
    }
    for (const [key, value] of valueOf) {
      if (!byValue.has(value)) byValue.set(value, []);
      byValue.get(value).push(key);
    }
    let set = 0;
    for (const [value, keys] of byValue) {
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
