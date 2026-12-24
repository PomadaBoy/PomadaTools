// How every number is typed and written (README, Numbers): the one reader of what is typed in a field, a
// rule, a formula or an imported table (typed, and one for each kind of value), and the one writer of
// what the viewer shows (written, and one for each kind). And the display units (Settings > Units;
// CONTEXT.md, Units): how the lengths, areas, volumes and weights the viewer measures or works out are
// written, and what a length or an area typed without a unit is in.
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

// ---------- writing: one writer for every number the viewer shows (README, Numbers) ----------
// a number format takes a few milliseconds to make, and the label by the pointer needs one at every move
const formats = new Map();
/**
 * A number written: a point as the decimal sign and thousands not set apart, on every computer, so that it is
 * read back as it is (typed, below). places: its decimals; trim: zeros at the end dropped. The CSV of
 * Quantities alone has the region's sign (qto.js toCsv).
 */
export function written(v, places = 0, trim = false) {
  const key = trim ? -1 - places : places;
  let f = formats.get(key);
  if (!f) formats.set(key, (f = new Intl.NumberFormat('en-US', { useGrouping: false, minimumFractionDigits: trim ? 0 : places, maximumFractionDigits: places })));
  const text = f.format(Object.is(v, -0) ? 0 : v);
  return text === '-0' ? '0' : text;
}
/**
 * The number of a text that is kept as a value (an Area's numbers, a Part's share): colours are picked
 * for such texts and rules ask for them, so it is rounded as it always was.
 */
export const keptNumber = (v, places) => v.toFixed(places);
/** A number as exact as it was typed, for a field and an own parameter's text: 10 significant digits (or digits), a point, no thousands, no exponent. */
export function exact(n, digits = 10) {
  const s = String(Number(n.toPrecision(digits)));
  return /e/i.test(s) ? n.toFixed(Math.max(0, Math.min(20, -Math.floor(Math.log10(Math.abs(n) || 1)) + digits - 1))).replace(/\.?0+$/, '') : s;
}
/** A density as shown, up to 3 decimals: "2500 kg/m³". */
export const density = (d) => `${written(d, 3, true)} kg/m³`;
/** An angle as shown, up to 3 decimals: "12.5°"; places: always so many, for one that changes as it is looked at. */
export const angle = (deg, places = null) => `${written(deg, places ?? 3, places == null)}°`;

/**
 * An SI value written in the unit now: "1234.568 m".
 * unit: false leaves the unit out; trim: true drops zeros at the end ("8.53 m³", not 8.530);
 * decimals: fewer (or more) than the setting's; rough: a size to a tenth of a metre (12.5 m,
 * 12500 mm), zeros at the end dropped.
 */
export function fmt(kind, si, { unit = true, trim = false, rough = false, decimals = units[kind].decimals } = {}) {
  if (rough) { decimals = Math.max(0, Math.round(1 + Math.log10(size(kind, units[kind].unit)))); trim = true; }
  const text = written(inUnit(kind, si), decimals, trim);
  return unit ? `${text} ${units[kind].unit}` : text;
}

/** A length (metres) as shown: "1.250 m", "1250 mm". */
export const len = (m, opts) => fmt('length', m, opts);
/** A length's number only, as shown: "1.250"; the unit said once next to several. */
export const lenN = (m, opts) => fmt('length', m, { ...opts, unit: false });
/** An area (m²) as shown: "12.50 m²". */
export const area = (m2, opts) => fmt('area', m2, opts);
/** A volume (m³) as shown, zeros at the end dropped: "8.53 m³". */
export const volume = (m3, opts) => shown('volume', m3, opts);
/** A weight (kg) as shown, zeros at the end dropped: "1250 kg". */
export const weight = (kg, opts) => shown('weight', kg, opts);
const TRIMMED = new Set(['volume', 'weight']);
/** An SI value of any kind as that kind is shown, zeros at the end dropped or not: "8.53 m³", "12.50 m²". */
export const shown = (kind, si, opts) => fmt(kind, si, { trim: TRIMMED.has(kind), ...opts });

/** A length in the unit now for a field to edit: no digit grouping, a decimal point, zeros at the end dropped ("2.5", "2500"). */
export const lenInput = (m) => lenN(m, { trim: true });

/** A length in the unit now for a field to edit, as exact as it was typed: "2.5". */
export const lenExact = (m) => exact(inUnit('length', m));
/** An area in the unit now for a field to edit, as exact as it was typed: "2.5". */
export const areaInput = (m2) => exact(inUnit('area', m2));

/** Metres with 3 decimals: a position. */
export const metres = (v) => written(v, 3);

const WORDS = { m: 'metres', cm: 'centimetres', mm: 'millimetres', km: 'kilometres' };
/** The length unit now in words, for notes and labels: "metres", "millimetres". */
export const lengthWord = () => WORDS[units.length.unit];

// how much one of each unit is, in SI
const IN_SI = {
  length: { km: 1000, m: 1, dm: 0.1, cm: 0.01, mm: 0.001 },
  area: { 'm²': 1, m2: 1, 'dm²': 1e-2, 'cm²': 1e-4, 'mm²': 1e-6, ha: 1e4 },
  volume: { 'm³': 1, m3: 1, 'dm³': 1e-3, 'cm³': 1e-6, 'mm³': 1e-9, l: 1e-3, L: 1e-3 },
  weight: { kg: 1, g: 1e-3, t: 1000, tonne: 1000, tonnes: 1000 },
  // typed only: a File's texts in these are shown and added up as they are
  density: { 'kg/m³': 1, 't/m³': 1000, 'g/cm³': 1000, 'kg/dm³': 1000 },
  angle: { '°': 1 },
};

// ---------- reading what is typed: one reader for every field (README, Numbers) ----------
// A point or a comma is the decimal sign: 1.500 and 1,500 are 1.5. Thousands may be set apart with
// spaces or apostrophes where only one number can be typed. What can be read two ways is refused
// with words that say how to write it. A File's own texts are read by text.js, not by this.
const plainText = (text) => String(text ?? '').trim().replace(/[\u00a0\u2009\u202f]/g, ' ').replace(/’/g, "'").replace(/−/g, '-');
// digits, marks, and spaces or an apostrophe between two of them
const RUN = "[\\d.,](?:[\\d.,]|(?:'| +)(?=\\d))*";
/** What a number typed at the start of a text may be, with all its marks and spaces: "1 500,5" of "1 500,5 * [Volume]", "1e3"; '' for none. */
export const runOf = (text) => new RegExp(`^${RUN}(?:e[-+]?\\d+)?`, 'i').exec(plainText(text))?.[0] ?? '';
// a sign; the number; what is written after it
const TYPED = new RegExp(`^([-+]?)(${RUN})\\s*(.*)$`, 's');
const APART = /^[1-9]\d{0,2}([ '])\d{3}(?:\1\d{3})*(?:[.,]\d*)?$/;
/** "1.500,5", "1,500.5" or "1.234.567" without what sets its thousands apart: "1500.5"; null for any other text with two marks ("5.1.3", "2..5"). */
function oneMark(body) {
  const m = /^(\d{1,3})((?:([.,])\d{3})(?:\3\d{3})*)(?:([.,])(\d+))?$/.exec(body);
  return m && m[3] !== m[4] ? `${m[1]}${m[2].replace(/\D/g, '')}${m[5] ? `.${m[5]}` : ''}` : null;
}

/**
 * A number typed: { value, unit: what is written after it, '' for nothing }; or { error }: why it is
 * refused and how to write it, '' when it is no number at all; write: that number with its unit, when it has two marks.
 */
export function typed(text) {
  const [, sign, body, unit] = TYPED.exec(plainText(text)) ?? [];
  if (!/\d/.test(body ?? '')) return { error: '' };
  if (body.replace(/[^.,]/g, '').length > 1) {
    const one = oneMark(body), write = one && `${sign === '-' ? '-' : ''}${one}${unit && ` ${unit}`}`;
    return write ? { error: `Two decimal signs. Write ${write}`, write } : { error: '' };
  }
  if (/[ ']/.test(body) && !APART.test(body)) return { error: 'Not one number. Write it without spaces, as 1500' };
  const digits = `${sign}${body.replace(/[ ']/g, '').replace(',', '.')}`, [, power, after] = /^(e[-+]?\d+)\s*(.*)$/is.exec(unit) ?? [];
  if (power) return { error: Number.isFinite(Number(digits + power)) ? `Write ${exact(Number(digits + power))}${after && ` ${after}`}, not ${plainText(text)}` : '' };
  return { value: Number(digits) + 0, unit };
}

// a unit as the table has it: "m2" is m²
const squared = (unit) => String(unit ?? '').trim().replace(/([a-z])([23])(?!\d)/gi, (_, letter, n) => letter + (n === '2' ? '²' : '³'));
// the other names of one unit
const SAME = new Map(Object.entries({
  CF: 'ft³', CY: 'yd³', SF: 'ft²', SY: 'yd²', LF: 'ft', "'": 'ft', '′': 'ft', '"': 'in', '″': 'in',
  lbs: 'lb', kips: 'kip', tons: 'ton', acres: 'acre', tonne: 't', tonnes: 't', l: 'L',
}));
/**
 * A unit by one name, whichever way it is written: "m3" is m³, "CF" and "ft3" are ft³, "lbs" is lb; any other text
 * as it is. For adding up what is in one unit: a rule, a mass and an import know the units of IN_SI, and no more.
 */
export const unitName = (unit) => { const u = squared(unit); return SAME.get(u) ?? u; };
const NONE_OF = {
  length: 'length: write it in mm, cm, dm, m or km', area: 'area: write it in mm², cm², dm² or m²',
  density: 'density: write it in kg/m³, t/m³ or g/cm³', angle: 'angle: write it in degrees',
};
/** A number typed for a kind of value, in SI (an angle: degrees): { si } or { error }; bare: the unit of one that says none. */
function typedAs(kind, text, bare) {
  const t = typed(text);
  if (t.error != null) return t;
  const unit = squared(t.unit || bare), size = IN_SI[kind][unit] ?? IN_SI[kind][unit.toLowerCase()];
  if (typeof size !== 'number') return { error: `“${plainText(text)}” is no ${NONE_OF[kind]}` };
  return { si: size < 1 ? t.value / Math.round(1 / size) : t.value * size };
}

// "1 200", "12 500 mm" where several can be typed: one number with its thousands set apart, or two: nobody can tell
const ONE_OR_TWO = /(?:^|[\s;])([-+]?[1-9]\d{0,2}(?: +\d{3})+(?:[.,]\d+)?)(?!\d)/;
const LENGTHS = Object.keys(IN_SI.length).sort((a, b) => b.length - a.length).join('|'), UNIT_NEXT = new RegExp(`(\\d|[.,])\\s+(?=(?:${LENGTHS})\\b)`, 'gi');
/** Several numbers typed, with ";", spaces or a comma and a space between them, each read by one(text): { list } or { error }. */
export function typedSeveral(text, one) {
  const t = plainText(text), two = ONE_OR_TWO.exec(t)?.[1], marked = /\d{1,3}(?:'\d{3})+/.exec(t)?.[0];
  if (two) return { error: `“${two}” can be one number or two. Write ${two.replace(/ +/g, '')}, or ${two.split(/ +/).join('; ')}` };
  if (marked) return { error: `Write ${marked.replace(/'/g, '')}, not ${marked}` };
  const all = t.replace(UNIT_NEXT, '$1').split(/\s*;\s*|,\s+|\s+/).filter(Boolean).map(one);
  return all.length ? all.find((x) => x.error != null) ?? { list: all.map((x) => x.si) } : { error: '' };
}

const READ = {
  length: (text) => typedAs('length', text, units.length.unit),
  metres: (text) => typedAs('length', text, 'm'),
  area: (text) => typedAs('area', text, units.area.unit),
  angle: (text) => typedAs('angle', text, '°'),
  density(text) { const r = typedAs('density', text, 'kg/m³'); return r.si < 0 ? { error: 'A density is not less than 0' } : r; },
  lengths: (text) => typedSeveral(text, READ.length),
  size(text) {
    const sides = plainText(text).split(/\s*[x×*]\s*/i);
    if (sides.length === 1) { const r = READ.lengths(sides[0]); return r.list?.length > 2 ? { error: '' } : r; }
    const unit = new RegExp(`(?:${LENGTHS})$`, 'i').exec(sides[1])?.[0];
    if (unit && !/[a-z]$/i.test(sides[0])) sides[0] += unit;
    const all = sides.map(READ.length);
    return all.length > 2 ? { error: '' } : all.find((x) => x.error != null) ?? { list: all.map((x) => x.si) };
  },
};
/** Why what is typed for a kind (length, metres, area, angle, density, lengths, size) is refused, and how to write it; '' when it is no number at all, or is right. */
export const whyNot = (kind, text) => READ[kind](text).error ?? '';
/** The same as a note under a field; otherwise: the field's own words, for what is no number at all or does not fit it. */
export const refused = (kind, text, otherwise) => { const why = whyNot(kind, text); return why ? `${why}.` : otherwise; };

/** One length typed, in metres: "2.5" or "2,5" in the length unit now, or with its own ("2500 mm", "2.5m"); null when it is refused. */
export const readLength = (text) => READ.length(text).si ?? null;
/** The same, in metres when it says no unit, whatever the unit now: along an axis, as stations are. */
export const readMetres = (text) => READ.metres(text).si ?? null;
/** Several lengths typed, in metres: "12; 24,5 37" or "12 m; 2500 mm" -> [12, 24.5, 37]; null when one is refused ("1 200": one or two) or none is typed. */
export const readLengths = (text) => READ.lengths(text).list ?? null;
/**
 * A rectangle's size typed, in metres: "3 × 2", "3 000 × 2 000", "3000 2000", "3 x 2 m" (both in metres), or
 * one side of a square: [3, 2] or [3]; null when it is refused.
 */
export const readSize = (text) => READ.size(text).list ?? null;
/** An angle typed, in degrees: "12.5", "12,5", "-30°"; null when it is refused. */
export const readAngle = (text) => READ.angle(text).si ?? null;
/** A density typed, in kg/m³: "2500", "2500 kg/m3", "2.5 t/m³"; null when it is refused. */
export const readDensity = (text) => READ.density(text).si ?? null;
/** One area typed, in m²: "2.5" or "2,5" in the area unit now, or with its own ("2.5 m²", "2500 cm2"); null when it is refused. */
export const readArea = (text) => READ.area(text).si ?? null;

/** How many of `unit` one of a unit typed is, small letters or capitals, but mPa is no MPa; null when it can't be turned into it. */
function scaleTyped(from, unit) {
  const [a, b] = [squared(from), squared(unit)], d = IN_SI.density, milli = /^m./i.test(a) && a[0] !== b[0];
  if (a === b || (!milli && a.toLowerCase() === b.toLowerCase())) return 1;
  return d[a] && d[b] ? d[a] / d[b] : unitScale(a, b) ?? unitScale(a.toLowerCase(), b);
}
/**
 * A number typed, or imported as text, for a value kept in `unit` (an own parameter's: any text, '' for none):
 * { value } or { error }. Another unit of the kind is turned into it ("1200 mm" in m: 1.2); bare: the unit
 * of one that says none.
 */
export function readIn(text, unit = '', bare = unit) {
  const said = plainText(text), own = /^\d/.test(unit) && said.endsWith(unit);   // a unit such as 1/m
  const t = typed(own ? said.slice(0, -unit.length) : said);
  if (t.error != null) return { error: t.error || 'Not a number' };
  const scale = unit ? scaleTyped(t.unit || bare || unit, unit) : !t.unit || t.unit === '%' || t.unit === bare ? 1 : null;
  if (scale == null) return { error: unit ? `${t.unit || bare} can't be turned into ${unit}` : `It has no unit. Write ${t.value}` };
  return { value: scale === 1 ? t.value : Number((t.value * scale).toPrecision(12)) };
}

// ---------- a parameter's number, by the unit its text is written in ----------

/**
 * How a column of numbers written in `unit` ("mm", "m²") is added up in the units chosen:
 * { scale, unit, places, trim: whether zeros at the end are dropped where one is written alone (shown) };
 * null when `unit` is none of those, or its kind is at its default (then a table keeps each column in the
 * unit the file writes it, as before Settings).
 */
export function columnIn(unit) {
  const r = toSI(1, unitName(unit));
  if (!r || atDefault(r.kind)) return null;
  return { scale: r.si * inUnit(r.kind, 1), unit: units[r.kind].unit, places: units[r.kind].decimals, trim: TRIMMED.has(r.kind) };
}

/**
 * The decimals a sum of numbers written in texts is shown with: as many as the texts have (decimals: the most of
 * them), and 2 when those are rounded to whole numbers but the numbers are not (fractional: "86 m²" is 86.37).
 */
export const sumPlaces = (decimals, fractional) => Math.min(6, decimals > 0 ? decimals : fractional ? 2 : 0);
/** Whether a number is no whole one. */
export const isFraction = (n) => Math.abs(n - Math.round(n)) > 1e-9 * Math.max(1, Math.abs(n));

const UNIT = /^(?:(?:[kcdmµ]?m|ft|in|yd)[²³23]?|k?g|t|tonnes?|lbs?|kips?|[kMGd]?N|[kMG]?Pa|bar|[lL]|gal|ha|CF|CY|SF|SY|LF|h|min|s|°|°C|k?W|%|‰|€|\$|EUR|USD|RSD|din|pcs|kom)$/;
/** Whether a text is a unit, or units multiplied or divided: "m³", "kg/m³", "kN·m"; "gross" and "planned" are none. */
export const isUnit = (text) => String(text ?? '').split(/[/·*]/).every((u) => UNIT.test(u.trim()));

/** How many of unit b one of unit a is: 0.001 for mm in m; 1 for the same, and where one says none; null when they can't be turned into each other. */
export function unitScale(a, b) {
  if (!squared(a) || !squared(b) || squared(a) === squared(b)) return 1;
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
