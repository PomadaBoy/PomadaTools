// Small words shared by the modules: names compared, things counted, numbers read. Pure.

/** A name to compare: any case, no spaces around it. */
export const fold = (s) => String(s ?? '').trim().toLocaleLowerCase();
/** "1 element", "3 elements"; many: a plural of its own ("clashes"). */
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "a, b and c". */
export const andOf = (list) => [list.slice(0, -1).join(', '), list.at(-1)].filter(Boolean).join(' and ');

/**
 * What an Element is called, from its data and its File's source: an IFC one by its name, a
 * drawing's by its block, a Revit one by its type; '' when it has none of them.
 */
export const nameOf = (d, source) => String((/^ifc$/i.test(source ?? '') ? d.name || d.type : /^dwg$/i.test(source ?? '') ? d.block || d.type : d.type || d.family) || '');

// a number as Revit writes one, with digit grouping: the unit is what follows it
// ("13.8000" is not 13 800 and a 0: a group is exactly three digits)
export const LEADING_NUMBER = /^\s*[-+−]?(?:\d{1,3}(?:[,.\u00a0\u2009\u202f '’]\d{3})+(?!\d)(?:[.,]\d+)?|\d+(?:[.,]\d+)?|[.,]\d+)/;
/** What follows the number in a text: "13.80 m³" -> "m³". */
export const unitOf = (text) => text.replace(LEADING_NUMBER, '').trim();

/** A text that starts with a number, its thousands set apart with spaces (U+00A0, U+2009, U+202F too) or apostrophes ("1 234.5 m³", "12'500"): without those. */
export const ungrouped = (s) => s.replace(/^([-+]?\d{1,3})((?:[ \u00a0\u2009\u202f'’]\d{3})+)(?!\d)/, (_, first, rest) => first + rest.replace(/\D/g, ''));

/**
 * The leading number of a display string: "8.53 m³" -> 8.53, "1,5" -> 1.5,
 * "25.0280" -> 25.028, "-3" -> -3, "1.234,5" -> 1234.5, "1,234.5" and "1 234.5" -> 1234.5.
 * NaN when the text does not start with a number.
 */
export function parseNumber(v) {
  if (typeof v === 'number') return v;
  if (v == null) return NaN;
  const s = ungrouped(String(v).trim().replace(/−/g, '-'));
  const m = s.match(/^[-+]?(?:\d[\d.,]*|[.,]\d+)/);
  if (!m) return NaN;
  let t = m[0].replace(/[.,]+$/, '');
  const dots = (t.match(/\./g) ?? []).length, commas = (t.match(/,/g) ?? []).length;
  if (dots && commas) {
    // both: the last one is the decimal separator, the other groups thousands
    t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else if (commas === 1) {
    t = t.replace(',', '.');
  } else if (commas > 1) {
    t = t.replace(/,/g, '');
  } else if (dots > 1) {
    t = t.replace(/\./g, '');
  }
  return parseFloat(t);
}
