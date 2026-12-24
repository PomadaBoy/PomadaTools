// Dates as Own parameters keep them (CONTEXT.md, Own parameter), and as Filter, Colour by and
// Quantities compare them: a day is kept as "YYYY-MM-DD", a month and year as "YYYY-MM". Each
// date parameter is written one of six ways, its format: a day as 2026-12-10, 10.12.2026 or
// 2026/12/10; only a month as 2026-12, 12.2026 or 2026/12. Any of the six is read. And how the viewer
// writes a moment, such as when a table was made: 2026-12-10 16:40.

export const DATE_FORMATS = [
  { id: 'yyyy-mm-dd', label: '2026-12-10', month: false },
  { id: 'dd.mm.yyyy', label: '10.12.2026', month: false },
  { id: 'yyyy/mm/dd', label: '2026/12/10', month: false },
  { id: 'yyyy-mm', label: '2026-12', month: true },
  { id: 'mm.yyyy', label: '12.2026', month: true },
  { id: 'yyyy/mm', label: '2026/12', month: true },
];
/** The format of a date parameter made before formats, or given none. */
export const DEFAULT_DATE_FORMAT = 'yyyy-mm-dd';
export const isDateFormat = (id) => DATE_FORMATS.some((f) => f.id === id);
/** A format by its id (the default for an unknown one). */
export const dateFormat = (id) => DATE_FORMATS.find((f) => f.id === id) ?? DATE_FORMATS[0];

const pad = (n) => String(n).padStart(2, '0');
/** "YYYY-MM-DD" when y-m-d is a real day, else null. */
export function isoDay(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCFullYear(y);   // years below 100 too
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}` : null;
}
const isoMonth = (y, m) => (m >= 1 && m <= 12 ? `${String(y).padStart(4, '0')}-${pad(m)}` : null);

/** Excel's day number (1900 system) as a day: 46000 -> "2025-12-09". */
export function excelDay(n) {
  if (!Number.isFinite(n) || n < 1 || n > 2958465) return null;
  const t = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000);
  return isoDay(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

// the six ways, and the groups holding year, month and day
const WRITTEN = [
  { id: 'yyyy-mm-dd', re: /^(\d{4})-(\d{1,2})-(\d{1,2})$/, y: 1, m: 2, d: 3 },
  { id: 'yyyy/mm/dd', re: /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, y: 1, m: 2, d: 3 },
  { id: 'dd.mm.yyyy', re: /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})\.?$/, y: 3, m: 2, d: 1 },   // 10.12.2026 or 10. 12. 2026.
  { id: 'yyyy-mm', re: /^(\d{4})-(\d{1,2})$/, y: 1, m: 2 },
  { id: 'yyyy/mm', re: /^(\d{4})\/(\d{1,2})$/, y: 1, m: 2 },
  { id: 'mm.yyyy', re: /^(\d{1,2})\.\s*(\d{4})\.?$/, y: 2, m: 1 },
];

/**
 * A date written one of the six ways: { key ("YYYY-MM-DD" or "YYYY-MM"), format (the way it was
 * written) }, else null. strict, for any parameter's value, where "1.2026" and "3.1415" are
 * numbers: a month written with a dot needs two digits and a year from 1900 to 2199.
 */
export function readDate(text, strict = false) {
  const s = String(text ?? '').trim();
  for (const w of WRITTEN) {
    const m = w.re.exec(s);
    if (!m) continue;
    const y = +m[w.y], mo = +m[w.m];
    if (strict && w.id === 'mm.yyyy' && (m[w.m].length !== 2 || y < 1900 || y > 2199)) return null;
    const key = w.d ? isoDay(y, mo, +m[w.d]) : isoMonth(y, mo);
    return key ? { key, format: w.id } : null;
  }
  return null;
}

/** A day or a month written in a format (a month in a day format: that format's month). */
export function formatDate(key, id) {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(String(key ?? ''));
  if (!m) return String(key ?? '');
  const [, y, mo, d] = m;
  const f = dateFormat(id);
  const sep = f.id.includes('.') ? '.' : f.id.includes('/') ? '/' : '-';
  const day = d && !f.month;
  if (sep === '.') return day ? `${d}.${mo}.${y}` : `${mo}.${y}`;
  return day ? `${y}${sep}${mo}${sep}${d}` : `${y}${sep}${mo}`;
}

/** Days since 1970 of a day (a month: its first day), else NaN. */
export function dayNumber(key) {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(String(key ?? ''));
  return m ? Date.UTC(+m[1], +m[2] - 1, m[3] ? +m[3] : 1) / 86400000 : NaN;
}
/** The day of a day number: "YYYY-MM-DD". */
export function dayOfNumber(n) {
  const t = new Date(Math.round(n) * 86400000);
  return isoDay(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** A moment by this computer's clock as the viewer writes it: its time alone, "16:40", and with its day, "2026-12-10 16:40". */
export const timeOf = (at) => { const t = new Date(at); return `${pad(t.getHours())}:${pad(t.getMinutes())}`; };
export const momentOf = (at) => { const t = new Date(at); return `${isoDay(t.getFullYear(), t.getMonth() + 1, t.getDate())} ${timeOf(t)}`; };

/** Two dates in time: -1, 0 or 1. A day and a month are compared by their months. */
export function compareDates(a, b) {
  if (a.length !== b.length) { a = a.slice(0, 7); b = b.slice(0, 7); }
  return a < b ? -1 : a > b ? 1 : 0;
}
