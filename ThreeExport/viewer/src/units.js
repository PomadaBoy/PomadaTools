// Display units (Settings > Units; CONTEXT.md, Units): how the lengths, areas, volumes and
// weights the viewer measures or works out are written, and how a length typed is read.
// Inside, the viewer keeps SI: metres, m², m³ and kg. The choice is kept in this browser for
// every PB Viewer page (not in the file). Not changed by it: parameter values from Revit or IFC
// (shown as the file writes them), point coordinates (metres) and stations (1+260). The units
// an IFC file itself is written in: ifc/units.js.

/** The units to choose from, each kind's first the default: [symbol, its size in SI, decimals it starts with]. */
export const UNITS = {
  length: [['m', 1, 3], ['cm', 0.01, 1], ['mm', 0.001, 0], ['km', 1000, 3]],
  area: [['m²', 1, 2], ['cm²', 1e-4, 0], ['mm²', 1e-6, 0]],
  volume: [['m³', 1, 3], ['dm³', 1e-3, 0], ['cm³', 1e-6, 0]],
  weight: [['kg', 1, 0], ['g', 1e-3, 0], ['t', 1000, 3]],
};
export const KINDS = Object.keys(UNITS);
export const MAX_DECIMALS = 6;

const STORE = 'rte-units';
const defaults = () => Object.fromEntries(KINDS.map((k) => [k, { unit: UNITS[k][0][0], decimals: UNITS[k][0][2] }]));

/** The units now: { length: { unit, decimals }, area, volume, weight }. Change them with setUnit. */
export const units = defaults();

const size = (kind, unit) => UNITS[kind].find(([u]) => u === unit)?.[1];

/**
 * Chooses a kind's unit, and its decimals (left out: the ones the unit starts with, the same
 * step as before where it can: 3 decimals of a metre are 0 of a millimetre). An unknown unit
 * or kind changes nothing. Returns whether something changed.
 */
export function setUnit(kind, unit, decimals) {
  const u = UNITS[kind]?.find(([s]) => s === unit);
  if (!u) return false;
  const d = Number.isInteger(decimals) ? Math.min(MAX_DECIMALS, Math.max(0, decimals)) : u[2];
  if (units[kind].unit === unit && units[kind].decimals === d) return false;
  units[kind] = { unit, decimals: d };
  return true;
}

/** Back to metres, m², m³ and kg. */
export function resetUnits() { Object.assign(units, defaults()); }

/** The units kept in this browser, taken (what is not a known unit is left as it is). */
export function loadUnits(storage = globalThis.localStorage) {
  let kept = null;
  try { kept = JSON.parse(storage?.getItem(STORE) ?? 'null'); } catch { /* storage blocked, or not JSON */ }
  for (const k of KINDS) if (kept?.[k]) setUnit(k, kept[k].unit, kept[k].decimals);
}

/** The units now, kept in this browser. */
export function saveUnits(storage = globalThis.localStorage) {
  try { storage?.setItem(STORE, JSON.stringify(units)); } catch { /* private window */ }
}

/** Whether a kind is at its default: metres with 3 decimals, m² with 2, m³ with 3, kg with 0. */
export const atDefault = (kind) => units[kind].unit === UNITS[kind][0][0] && units[kind].decimals === UNITS[kind][0][2];
/** Whether every kind is at its default. */
export const atDefaults = () => KINDS.every(atDefault);

/** A kind's unit now: 'mm'. */
export const unitOf = (kind) => units[kind].unit;

// a unit smaller than SI's by its whole number of them in one (1000 mm in a metre): 0.0215 m is
// 21.5 mm and rounds to 22, where 0.0215 / 0.001 would be 21.4999… and round to 21
const per = (kind) => { const f = size(kind, units[kind].unit); return f < 1 ? [Math.round(1 / f), true] : [f, false]; };

/** An SI value in the unit now: 1.25 (m) -> 1250 (mm). */
export const inUnit = (kind, si) => { const [f, small] = per(kind); return small ? si * f : si / f; };

/** A value in the unit now, in SI: 1250 (mm) -> 1.25 (m). */
export const fromUnit = (kind, shown) => { const [f, small] = per(kind); return small ? shown / f : shown * f; };

// a number format takes a few milliseconds to make, and the label by the pointer needs one at every move
const formats = new Map();
function formatOf(locale, min, max) {
  const key = `${locale}|${min}|${max}`;
  if (!formats.has(key)) formats.set(key, new Intl.NumberFormat(locale, { minimumFractionDigits: min, maximumFractionDigits: max }));
  return formats.get(key);
}

/**
 * An SI value written in the unit now, in the reader's number format: "1,234.568 m".
 * unit: false leaves the unit out; trim: true drops zeros at the end ("8.53 m³", not 8.530);
 * decimals: fewer (or more) than the setting's; rough: a size to a tenth of a metre (12.5 m,
 * 12 500 mm), zeros at the end dropped.
 */
export function fmt(kind, si, { unit = true, trim = false, rough = false, decimals = units[kind].decimals, locale } = {}) {
  if (rough) { decimals = Math.max(0, Math.round(1 + Math.log10(size(kind, units[kind].unit)))); trim = true; }
  const v = inUnit(kind, si);
  const text = formatOf(locale, trim ? 0 : decimals, decimals).format(Object.is(v, -0) ? 0 : v);
  return unit ? `${text} ${units[kind].unit}` : text;
}

/** A length (metres) as shown: "1.250 m", "1 250 mm". */
export const len = (m, opts) => fmt('length', m, opts);
/** A length's number only, as shown: "1.250"; the unit said once next to several. */
export const lenN = (m, opts) => fmt('length', m, { ...opts, unit: false });
/** An area (m²) as shown: "12.50 m²". */
export const area = (m2, opts) => fmt('area', m2, opts);
/** A volume (m³) as shown, zeros at the end dropped: "8.53 m³". */
export const volume = (m3, opts) => fmt('volume', m3, { trim: true, ...opts });
/** A weight (kg) as shown, zeros at the end dropped: "1 250 kg". */
export const weight = (kg, opts) => fmt('weight', kg, { trim: true, ...opts });

/** A length in the unit now for a field to edit: no digit grouping, a decimal point, zeros at the end dropped ("2.5", "2500"). */
export const lenInput = (m) => String(Number(inUnit('length', m).toFixed(units.length.decimals)));

/** An area in the unit now for a field to edit, as exact as it was typed: "2.5". */
export const areaInput = (m2) => String(Number(inUnit('area', m2).toPrecision(10)));

/** Metres with 3 decimals, in the reader's number format. */
export function metres(v, locale) {
  return v.toLocaleString(locale, { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

const WORDS = { m: 'metres', cm: 'centimetres', mm: 'millimetres', km: 'kilometres' };
/** The length unit now in words, for notes and labels: "metres", "millimetres". */
export const lengthWord = () => WORDS[units.length.unit];

// ---------- reading what is typed ----------
const LENGTH_IN = { km: 1000, m: 1, dm: 0.1, cm: 0.01, mm: 0.001 };
/**
 * A number as typed, or as the viewer writes it: "2.5", "2,5", "1,234.5", "1 234,5", "12 500".
 * One mark with three digits after it ("1,500") is a decimal point; whole: in a unit nobody types
 * thousandths of (mm, cm) it sets the thousands apart, as the viewer writes them. NaN for anything else.
 */
function typedNumber(text, whole) {
  const t = text.replace('−', '-').replace(/[\u00a0\u202f]/g, ' ').replace('’', "'");
  if (/^[-+]?(\d+([.,]\d*)?|[.,]\d+)$/.test(t)) return Number(whole && /^[-+]?[1-9]\d{0,2}[.,]\d{3}$/.test(t) ? t.replace(/[.,]/, '') : t.replace(',', '.'));
  const m = /^([-+]?\d{1,3})(?:([.,' ])\d{3})(?:\2\d{3})*(?:([.,])\d+)?$/.exec(t);
  if (!m || m[3] === m[2]) return NaN;
  return Number(t.replaceAll(m[2], '').replace(',', '.'));
}
const SIGNS = "[-+−]?[\\d.,'’ \u00a0\u202f]*\\d[.,]?";
const ONE = new RegExp(`^(${SIGNS})\\s*(km|dm|cm|mm|m)?$`, 'i');

/** One length typed, in metres: "2.5" or "2,5" in the length unit now, or with its own ("2500 mm", "2.5m"); null when it is no length. */
export function readLength(text) {
  const m = ONE.exec(String(text ?? '').trim());
  if (!m) return null;
  const own = m[2]?.toLowerCase(), v = typedNumber(m[1].trim(), ['mm', 'cm'].includes(own ?? units.length.unit));
  if (!Number.isFinite(v)) return null;
  return own ? v * LENGTH_IN[own] : fromUnit('length', v);
}

const UNIT_NEXT = /(\d|[.,])\s+(?=(?:km|dm|cm|mm|m)\b)/gi;
/** "1 200", "12 500 mm": a number with its thousands set apart, or two numbers: nobody can tell. */
const ONE_OR_TWO = /(?:^|\s)[-+−]?\d{1,3}[ \u00a0\u202f]\d{3}(?!\d)/;
/**
 * Several lengths typed, in metres: "12; 24,5 37" or "12 m; 2500 mm" -> [12, 24.5, 37]. Between ";" each
 * may have its thousands set apart ("1 200; 2 400": two); without one, "1 200" could be one length
 * or two, and is none. null when one is no length or none is typed.
 */
export function readLengths(text) {
  const parts = String(text ?? '').trim().split(/\s*;\s*/).filter(Boolean);
  if (parts.length === 1 && ONE_OR_TWO.test(parts[0])) return null;
  const out = parts.flatMap((p) => { const one = readLength(p); return one != null ? [one] : p.replace(UNIT_NEXT, '$1').split(/\s+/).map(readLength); });
  return out.length && out.every((x) => x != null) ? out : null;
}

/**
 * A rectangle's size typed, in metres: "3 × 2", "3000 2000", "3 x 2 m" (both in metres), or one side
 * of a square: [3, 2] or [3]; null when it is none ("1 200": one length or two).
 */
export function readSize(text) {
  const sides = String(text ?? '').trim().split(/\s*[x×*]\s*/i);
  if (sides.length === 1) { const n = readLengths(sides[0]); return n && n.length <= 2 ? n : null; }
  const unit = /(?:km|dm|cm|mm|m)$/i.exec(sides[1])?.[0];
  if (unit && !/[a-z]$/i.test(sides[0])) sides[0] += unit;
  const out = sides.map(readLength);
  return out.length === 2 && out.every((x) => x != null) ? out : null;
}

/** An angle typed, in degrees: "12.5", "12,5", "-30°"; null when it is none. */
export function readAngle(text) {
  const v = typedNumber(String(text ?? '').trim().replace(/\s*°$/, ''), false);
  return Number.isFinite(v) ? v : null;
}

/** A density typed, in kg/m³: "2500", "2 500", "2.500" (nobody types thousandths of it), "2500 kg/m3"; null when it is none. */
export function readDensity(text) {
  const v = typedNumber(String(text ?? '').trim().replace(/\s*kg\/m[³3]$/i, ''), true);
  return Number.isFinite(v) && v >= 0 ? v : null;
}

/** One area typed, in m²: "2.5" or "2,5" in the area unit now, or with its own ("2.5 m²", "2500 cm2"); null when it is no area. */
export function readArea(text) {
  const m = new RegExp(`^(${SIGNS})\\s*(?:(m|dm|cm|mm)[²2])?$`, 'i').exec(String(text ?? '').trim());
  if (!m) return null;
  const own = m[2]?.toLowerCase(), v = typedNumber(m[1].trim(), ['mm', 'cm'].includes(own ?? units.area.unit.replace(/[²2]$/, '')));
  if (!Number.isFinite(v)) return null;
  return own ? v * IN_SI.area[`${own}²`] : fromUnit('area', v);
}

// ---------- a parameter's number, by the unit its text is written in ----------
const IN_SI = {
  length: LENGTH_IN,
  area: { 'm²': 1, m2: 1, 'dm²': 1e-2, 'cm²': 1e-4, 'mm²': 1e-6, ha: 1e4 },
  volume: { 'm³': 1, m3: 1, 'dm³': 1e-3, 'cm³': 1e-6, 'mm³': 1e-9, l: 1e-3, L: 1e-3 },
  weight: { kg: 1, g: 1e-3, t: 1000, tonne: 1000, tonnes: 1000 },
};

/**
 * How a column of numbers written in `unit` ("mm", "m²") is added up in the units chosen:
 * { scale, unit, places }; null when `unit` is none of those, or its kind is at its default
 * (then a table keeps each column in the unit the file writes it, as before Settings).
 */
export function columnIn(unit) {
  const r = toSI(1, unit);
  if (!r || atDefault(r.kind)) return null;
  return { scale: r.si * inUnit(r.kind, 1), unit: units[r.kind].unit, places: units[r.kind].decimals };
}

const UNIT = /^(?:(?:[kcdmµ]?m|ft|in|yd)[²³23]?|k?g|t|tonnes?|lbs?|kips?|[kMGd]?N|[kMG]?Pa|bar|[lL]|gal|ha|CF|CY|SF|SY|LF|h|min|s|°|°C|k?W|%|‰|€|\$|EUR|USD|RSD|din|pcs|kom)$/;
/** Whether a text is a unit, or units multiplied or divided: "m³", "kg/m³", "kN·m"; "gross" and "planned" are none. */
export const isUnit = (text) => String(text ?? '').split(/[/·*]/).every((u) => UNIT.test(u.trim()));

const plainUnit = (u) => String(u ?? '').trim().replace('³', '3').replace('²', '2');
/** How many of unit b one of unit a is: 0.001 for mm in m; 1 for the same, and where one says none; null when they can't be turned into each other. */
export function unitScale(a, b) {
  if (!plainUnit(a) || !plainUnit(b) || plainUnit(a) === plainUnit(b)) return 1;
  const [x, y] = [toSI(1, String(a).trim()), toSI(1, String(b).trim())];
  return x && y && x.kind === y.kind ? Number((x.si / y.si).toPrecision(12)) : null;
}

/** A number written in `unit` ("m²", "kg", "mm"), in SI: { kind, si }; null when the unit is none of those. */
export function toSI(value, unit) {
  for (const kind of KINDS) {
    const f = IN_SI[kind][unit];
    if (f != null) return { kind, si: value * f };
  }
  return null;
}
