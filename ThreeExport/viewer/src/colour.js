// Colour by parameter: pure logic, testable in Node. The viewer turns each entry's
// tone into a colour from the page's CSS tokens (--cb-s1 ... in template.html).
//
// Values: one colour per distinct value. The SLOTS most common get the page's palette
//   (fixed slot order, tones s1..s8); the others get generated colours (x1, x2 ...), which
//   anyone can change in the legend. Past MAX_VALUES the rest fold into "Other" (grey).
// Range:  numbers in up to BINS steps with about as many elements each, on a one-hue
//   ramp, light (low) to dark (high). Equal-width steps would put nearly everything in
//   the first step whenever one element is much bigger than the rest.
import { parseNumber, twoWays, thousandsIn, byExact, dateKey, NONE } from './filter.js';
import { unitOf } from './text.js';
import { unitScale, written, shown, columnIn, toSI, unitName, units as chosen } from './units.js';
import { readDate, dayNumber, dayOfNumber } from './dates.js';

export const SLOTS = 8;
export const BINS = 4;          // the light-theme ramp has four steps that stay distinct
export const MAX_VALUES = 250;  // values with their own colour; a longer legend would not be read
export const OTHER = 'Other';
export const NOT_A_NUMBER = 'Not a number';

const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
// A number as Revit writes one: "8.53 m³", "1,5", "1 234,5", "-3", "25.0280". Codes such as
// "5.1.3" and sizes such as "25 x 40" are text: after the number comes no digit
// but a unit's own ("12 m3", "2400 kg/m3"). Thousands are set apart by any space (U+00A0, U+2009, U+202F too) or apostrophe.
const NUMBER_VALUE = /^\s*[-+−]?(?:\d{1,3}(?:[,. '’\u00a0\u2009\u202f]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?|[.,]\d+)(?:\s*(?:[a-zA-Z€$]+\/)?(?:[kcdm]?m|ft|in|yd)[23](?:\/[a-zA-Z]+)?|\s*[^\d\s.,][^\d]*)?\s*$/;

/** The number in a value written as a number (with or without a unit); NaN for anything else. */
export function numberOf(key) {
  return NUMBER_VALUE.test(key) ? parseNumber(key.replace(/(\d)[ '’\u00a0\u2009\u202f](?=\d{3}\b)/g, '$1')) : NaN;
}

/** A date written any of the ways dates.js reads as its day number (days since 1970; a month: its first day), else NaN. */
export function dayOf(key) {
  return dayNumber(readDate(key)?.key);
}

/** Text key of a value: arrays are joined, null / '' -> NONE. */
export function valueKey(v) {
  if (Array.isArray(v)) v = v.filter((x) => x != null && String(x).trim() !== '').join(', ');
  if (v == null) return NONE;
  const s = String(v).trim();
  return s === '' ? NONE : s;
}

/** Without what adding and multiplying leave behind the last digits that count: 3.5999999999999996 is 3.6. */
const tidy = (n, digits = 10) => Number(n.toPrecision(digits));

/**
 * The unit written after the numbers ("8.53 m³" -> "m³"): the one most elements have, when
 * all of them can be turned into it ("3000 mm" beside "4 m"). list: [[text, how many]]. { unit, scales: what
 * the number of each is multiplied by }; unit '' when they can't be, or some have none: the numbers as they are.
 * said: the unit to read, as a column of Quantities has it: one name for one written two ways (m³ and m3, lb and lbs).
 * apart: they are in units that can't be compared (kg and m, or some without one).
 */
function commonUnit(list) {
  const units = new Map(), of = list.map(([text, n]) => { const u = unitOf(text); units.set(u, (units.get(u) ?? 0) + n); return u; });
  const unit = [...units].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  const scales = new Map([...units.keys()].map((u) => [u, u && unit ? unitScale(u, unit) : u === unit ? 1 : null]));
  const ways = [...units.keys()].filter((u) => unitName(u) === unitName(unit));
  if ([...scales.values()].includes(null)) return { unit: '', said: ways.length === units.size ? unitName(unit) : '', scales: of.map(() => 1), apart: ways.length !== units.size };
  return { unit, said: ways.length > 1 ? unitName(unit) : unit, scales: of.map((u) => scales.get(u)) };
}

/** Whether numbers without a unit are written as names are: 1.1, 1.9, 1.10. (One who writes numbers gives all as many decimals, or none, or drops the zeros at the end.) */
function likeNames(texts) {
  const decimals = texts.map((t) => /[.,](\d+)$/.exec(t)?.[1]).filter(Boolean);
  return decimals.some((d) => d.endsWith('0')) && new Set(decimals.map((d) => d.length)).size > 1;
}
/**
 * How big each of a parameter's values is, to put them in order of size; null when they stay in natural order: not all of them are numbers, their units
 * can't be compared, or they are months (12.2026) or names that look like numbers. list: [[text, its number (NaN: none), how many have it]]; areNumbers(): whether the File says they
 * are numbers (it has them beside the texts), asked for only when the texts leave it open.
 */
export function sizesOf(list, areNumbers) {
  if (!list.length || !list.every(([, n]) => Number.isFinite(n))) return null;
  // (a 0 is as big in every unit, also without one)
  const its = list.filter(([text, n]) => n !== 0 || unitOf(text)), { scales, apart } = commonUnit(its.map(([text, , count]) => [text, count]));
  let k = 0;
  if (apart || ((list.every(([text]) => dateKey(text)) || (list.every(([text]) => !unitOf(text)) && likeNames(list.map(([text]) => text)))) && !areNumbers())) return null;
  return list.map((x) => (x === its[k] ? tidy(x[1] * scales[k++], 12) : 0));
}

/** Items that have at least one of the keys. */
const countItems = (items, keys) => items.filter((it) => (Array.isArray(it) ? it : [it]).some((k) => keys.has(k))).length;

/** Rounds for the name of a step: enough decimals to tell neighbouring bounds apart, and as many more as asked for. */
export const formatBound = (x, step, more = 0) => written(x, boundPlaces(step) + more, true);
const boundPlaces = (step) => (step > 0 ? Math.min(4, Math.max(0, Math.ceil(-Math.log10(step)) + 1)) : 2);

// How numbers and dates were written before they were the same everywhere: as the computer's region has
// them. What was picked for a step of a range is kept by the step's name, here, in a file or in a view.
const REGIONS = [undefined, 'en-GB', 'en-US', 'de-DE', 'fr-FR', 'sr-Latn-RS', 'hr-HR', 'de-CH', 'sv-SE', 'es-ES', 'it-IT', 'pl-PL', 'cs-CZ', 'sl-SI', 'hu-HU', 'nl-NL'];
const oldBound = (step) => (x, region) => x.toLocaleString(region, { maximumFractionDigits: boundPlaces(step), minimumFractionDigits: 0 });
const oldDay = (x, region) => new Date(x * 86400000).toLocaleDateString(region, { timeZone: 'UTC' });

/**
 * items: one value per element, or an array of values (an element with several
 * materials); null and '' are NONE. Counts are elements: a value counts once per item.
 * mode: 'auto' (range for numbers with more than SLOTS values), 'values' or 'range'.
 * opts: { order, dates } for an Own parameter: order, a list's values, which take the
 *   palette and are shown in that order; dates: the values are dates, a range from earliest to
 *   latest even with few of them, values in time order: true (labelled "2026-12-10") or { day(value) -> day number, label(day number) -> text } (ownparams.js
 *   dateScale: the parameter's format).
 *   { kind } for a field the viewer works out: 'volume', 'area' or 'weight' (units.js): the numbers among the
 *   items are in SI, and written as Settings > Units has them; what reads the same then is one value.
 *   { text }: the values are names or texts, whatever they look like (Mark): in natural order, not by size.
 *   { exact(i) }: the exact number the File has beside item i's text (filter.js byExact), asked for only
 *   where the text can be read two ways, and to tell whether the texts are numbers, which go by size.
 *
 * Returns {
 *   kind: 'values' | 'range', canRange, bySettings: whether Settings > Units changes what the rows say,
 *   entries: [{ label, names, tone, count, keys?: [..] (Other), lo?, hi? (range) }],
 *   entryOf(value, exact()?) -> index into entries; rowAt(i): that of item i, already known (one value, not an array),
 *   rowOf(name) -> the index of the row a name kept is of, -1 for none; pickedRows(name -> anything) -> Map index -> that,
 *   nameNow(name) -> the name now of the step of a range that was called so before; undefined for none (range only)
 * }
 * names: what a colour picked for the row is kept by. No unit and no decimals of Settings are in them, so it is
 *   found again whatever those are: a File's text; each of the numbers the viewer worked out that are in the
 *   row, in SI ("3.6"); a step of a range in the File's unit, or in SI without one ("8.12 – 12").
 * tones: 's1'..'s8', 'x1'.. (generated: extraColour), 'q1'..'q4', 'other', 'none'.
 */
export function colourScheme(rawItems, mode = 'auto', { order = null, dates = false, kind: worked = null, text: named = false, exact = null } = {}) {
  const scale = dates === true ? { day: dayOf, label: dayOfNumber } : dates || null;
  // a value -> its id: its text, or that of a number worked out ("\0" before it), or of a text's other reading ("\0" after it)
  const values = new Map();   // id -> { text: what it is kept by, n: its number (NaN: none), si: worked out, twoWays, thousands: its other reading, id: that one's }
  const workedId = (n) => `\0${n}`;
  const idOf = (value, beside, i) => {
    if (worked && typeof value === 'number' && Number.isFinite(value)) {
      const n = tidy(value), id = workedId(n);
      if (!values.has(id)) values.set(id, { text: String(n), n, si: true });
      return id;
    }
    const text = valueKey(value);
    let v = values.get(text);
    if (!v) {
      const n = text === NONE ? NaN : scale ? scale.day(text) : numberOf(text);
      values.set(text, (v = { text, n, twoWays: !scale && Number.isFinite(n) && twoWays(text) }));
    }
    if (!v.twoWays) return text;
    if (byExact(v.n, () => (v.thousands ??= thousandsIn(text)), beside?.(i)) === v.n) return text;
    if (!v.id) values.set((v.id = `${text}\0`), { text, n: v.thousands });
    return v.id;
  };
  const items = rawItems.map((it, i) => (Array.isArray(it)
    ? [...new Set(it.map((x) => idOf(x)))].filter((k) => k !== NONE)
    : idOf(it, exact, i)));
  const counts = new Map();
  for (const it of items) {
    for (const k of new Set(Array.isArray(it) ? (it.length ? it : [NONE]) : [it])) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const keys = [...counts.keys()].filter((k) => k !== NONE);
  const nums = new Map();
  for (const k of keys) if (Number.isFinite(values.get(k).n)) nums.set(k, values.get(k).n);
  const distinctNums = new Set(nums.values()).size;
  // range needs two different numbers
  const canRange = distinctNums >= 2, inSI = !!worked && keys.some((k) => values.get(k).si);
  const allNumeric = keys.length > 0 && nums.size === keys.length;
  // (told by the values themselves, not by how many of them read the same at the decimals of Settings)
  const kind = mode === 'range' && canRange ? 'range'
    : mode === 'auto' && canRange && allNumeric && (scale || new Set(keys.map((k) => values.get(k).text)).size > SLOTS) ? 'range' : 'values';

  const entries = [];
  let nameNow, bySettings = inSI;
  const index = new Map();
  const namesOf = (ks) => [...new Set(ks.map((k) => values.get(k).text))];
  const add = (entry, ks) => {
    entries.push(entry);
    for (const k of ks) index.set(k, entries.length - 1);
  };

  if (kind === 'values') {
    const rows = new Map();   // what a row says -> { label, ids, count, n }
    for (const k of keys) {
      const { text, n, si } = values.get(k), label = si ? shown(worked, n) : text, row = rows.get(label);
      if (row) { row.ids.push(k); row.count += counts.get(k); } else rows.set(label, { label, ids: [k], count: counts.get(k), n });
    }
    // a File's own numbers, and an Own parameter's: by size, in one unit
    const rowsNow = [...rows.values()], sizes = scale || inSI || order || named ? null
      : sizesOf(rowsNow.map((r) => [r.label, r.n, r.count]), () => !!exact && items.some((id, i) => id !== NONE && typeof exact(i) === 'number'));
    sizes?.forEach((n, i) => { rowsNow[i].n = n; });
    // the most common values get the palette, the next ones generated colours, each group in the
    // order they are shown in: numbers by size, dates in time, the rest natural. A list's values: in the list's order.
    const rank = order ? new Map(order.map((v, i) => [valueKey(v), i])) : null;
    const size = (r) => (Number.isFinite(r.n) ? r.n : Infinity), byName = (a, b) => natural(a.label, b.label);
    const inOrder = scale || inSI || sizes ? (a, b) => (size(a) === size(b) ? 0 : size(a) - size(b)) || byName(a, b) : byName;   // (worked out: by size, whatever the unit)
    const placed = (r) => rank.get(r.label) ?? Infinity;
    const sorter = rank ? (a, b) => (placed(a) === placed(b) ? 0 : placed(a) - placed(b)) || byName(a, b) : inOrder;
    const byCount = rank ? [...rows.values()].sort(sorter) : [...rows.values()].sort((a, b) => b.count - a.count || inOrder(a, b));
    byCount.slice(0, SLOTS).sort(sorter).forEach((r, i) => { r.tone = `s${i + 1}`; });
    byCount.slice(SLOTS, MAX_VALUES).sort(sorter).forEach((r, i) => { r.tone = `x${i + 1}`; });
    for (const { label, ids, tone, count } of byCount.slice(0, MAX_VALUES).sort(sorter)) add({ label, names: namesOf(ids), tone, count }, ids);
    const rest = byCount.slice(MAX_VALUES).sort(sorter), left = rest.flatMap((r) => r.ids);
    if (rest.length) {
      const n = countItems(items, new Set(left));
      add({ label: OTHER, names: [OTHER], tone: 'other', count: n, keys: rest.map(({ label, count }) => ({ label, count })) }, left);
    }
  } else {
    const { unit, said, scales } = scale || inSI ? { unit: '' } : commonUnit([...nums.keys()].map((k) => [values.get(k).text, counts.get(k)]));
    const suffix = unit ? ` ${unit}` : '';
    if (scales) [...nums].forEach(([k, n], i) => { if (scales[i] !== 1) nums.set(k, tidy(n * scales[i], 12)); });
    // one number per element, sorted: the steps start at the quartiles
    const sorted = [];
    for (const [k, n] of nums) for (let c = counts.get(k); c > 0; c--) sorted.push(n);
    sorted.sort((a, b) => a - b);
    const min = sorted[0], max = sorted[sorted.length - 1];
    const starts = [min];
    for (let b = 1; b < BINS; b++) {
      const q = sorted[Math.floor((b * sorted.length) / BINS)];
      if (q > starts[starts.length - 1]) starts.push(q);
    }
    // decimals: enough to tell the closest bounds apart
    const gaps = [...starts, max].slice(1).map((v, i) => v - starts[i]).filter((g) => g > 0);
    const step = Math.min(...gaps, (max - min) / BINS);
    const nb = starts.length;
    const bins = starts.map((_, b) => ({
      label: '', tone: `q${nb === 1 ? 1 : 1 + Math.round((b * (BINS - 1)) / (nb - 1))}`,
      count: 0, lo: Infinity, hi: -Infinity, keys: [],
    }));
    for (const [k, n] of nums) {
      let b = nb - 1;
      while (b > 0 && n < starts[b]) b--;
      const bin = bins[b];
      bin.count += counts.get(k);
      bin.keys.push(k);
      bin.lo = Math.min(bin.lo, n);
      bin.hi = Math.max(bin.hi, n);
    }
    // a step is called by the smallest and largest number in it
    const named = (bin, bound, end) => { const lo = bound(bin.lo), hi = bound(bin.hi); return (lo === hi ? lo : `${lo} – ${hi}`) + end; };
    /** All steps, each number written by write(x, decimals): from this many decimals up, as many as it takes for no two to read the same. */
    const apart = (places, write, end) => {
      for (let k = places; ; k++) {
        const all = bins.map((bin) => named(bin, (x) => write(x, k), end));
        if (k >= 20 || new Set(all).size === all.length) return all;
      }
    };
    // kept by: as the File writes them, or in SI
    const names = scale ? bins.map((bin) => named(bin, scale.label, '')) : apart(0, (x, more) => formatBound(x, step, more), suffix);
    // what is read: in the unit and the decimals of Settings, for a File's numbers as a column of Quantities is
    const to = said ? columnIn(said) : null;
    const labels = inSI ? apart(chosen[worked].decimals, (x, decimals) => shown(worked, x, { unit: false, decimals }), ` ${chosen[worked].unit}`)
      : to ? apart(to.places, (x, k) => written(x * to.scale, k, to.trim), ` ${to.unit}`) : said && said !== unit ? apart(0, (x, more) => formatBound(x, step, more), ` ${said}`) : names;
    bySettings ||= !!said && !!toSI(1, unitName(said));
    bins.forEach((bin, i) => { bin.label = labels[i]; bin.names = [names[i]]; });
    if (!scale || dates === true) {
      const before = scale ? oldDay : oldBound(step);
      // (a browser and the next one may set thousands apart with another space or apostrophe)
      const alike = (name) => name.replace(/[\u00a0\u2009\u202f]/g, ' ').replace(/’/g, "'");
      let old = null;
      nameNow = (name) => (old ??= new Map(REGIONS.flatMap((r) => bins.map((bin, i) => [alike(named(bin, (x) => before(x, r), suffix)), names[i]])).reverse())).get(alike(name));   // (this computer's region counts first)
    }
    for (const bin of bins) {
      const ks = bin.keys;
      delete bin.keys;
      add(bin, ks);
    }
    const text = keys.filter((k) => !nums.has(k)).sort(natural);
    if (text.length) {
      const n = countItems(items, new Set(text));
      add({ label: NOT_A_NUMBER, names: [NOT_A_NUMBER], tone: 'other', count: n, keys: text.map((k) => ({ label: k, count: counts.get(k) })) }, text);
    }
  }
  if (counts.has(NONE)) add({ label: NONE, names: [NONE], tone: 'none', count: counts.get(NONE) }, [NONE]);

  const rowNamed = new Map(), rowSaying = new Map(entries.map((en, i) => [en.label, i]));
  entries.forEach((en, i) => { for (const name of en.names) if (!rowNamed.has(name)) rowNamed.set(name, i); });
  // a number kept that no Element has now, or with more digits than count: the row that says it
  const kept = (name) => (inSI && kind === 'values' && name.trim() ? tidy(Number(name)) : NaN);
  const rowOf = (name) => rowNamed.get(name) ?? (Number.isFinite(kept(name)) ? rowSaying.get(shown(worked, kept(name))) : undefined) ?? -1;
  /** Of several names of one row (values that read the same now), the one most Elements have counts. */
  const pickedRows = (picked) => {
    const out = new Map(), most = new Map();
    for (const [name, what] of Object.entries(picked ?? {})) {
      const i = rowOf(name), n = counts.get(workedId(kept(name))) ?? 0;
      if (i >= 0 && !(n <= most.get(i))) { out.set(i, what); most.set(i, n); }
    }
    return out;
  };
  const rowOfId = (id) => index.get(id) ?? index.get(NONE) ?? -1;
  return { kind, canRange, bySettings, entries, entryOf: (value, beside) => rowOfId(idOf(value, beside)), rowAt: (i) => rowOfId(items[i]), rowOf, pickedRows, ...(nameNow && { nameNow }) };
}

// ---------- generated colours ----------
// OKLCH (perceptual lightness, chroma, hue) to sRGB. Hues step by the golden angle, so
// neighbours in the list are far apart on the colour wheel, and the lightness takes turns
// at three levels; chroma is lowered where a colour would not fit in sRGB.
const GOLDEN = 137.508;
const LEVELS = [0.68, 0.52, 0.8];

function oklchToRgb(L, C, hDeg) {
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h), b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
const gamma = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);

/** The colour of generated tone x(j+1), as '#rrggbb'. */
export function extraColour(j) {
  const L = LEVELS[j % LEVELS.length];
  const hue = (40 + j * GOLDEN) % 360;
  let rgb;
  for (let C = 0.15; ; C -= 0.01) {
    rgb = oklchToRgb(L, C, hue);
    if (rgb.every((v) => v >= 0 && v <= 1) || C <= 0.03) break;
  }
  return `#${rgb.map((v) => Math.round(gamma(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** '#rrggbb' in lower case, or null for anything else. */
export function cleanHex(v) {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toLowerCase() : null;
}

/**
 * A colour typed by hand: #3a7bd5, 3a7bd5, #37d, or RGB as "58 123 213" / "58, 123, 213".
 * only: 'hex' or 'rgb' to take just that form. '#rrggbb' or null.
 */
export function parseColour(text, only = null) {
  const t = String(text ?? '').trim();
  const rgb = only === 'hex' ? null : /^(?:rgb\s*\(?)?\s*(\d{1,3})\s*[,;\s]\s*(\d{1,3})\s*[,;\s]\s*(\d{1,3})\s*\)?$/i.exec(t);
  if (rgb) {
    const v = rgb.slice(1, 4).map(Number);
    return v.every((x) => x <= 255) ? `#${v.map((x) => x.toString(16).padStart(2, '0')).join('')}` : null;
  }
  const h = only === 'rgb' ? null : /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(t);
  if (!h) return null;
  const d = h[1].length === 3 ? [...h[1]].map((c) => c + c).join('') : h[1];
  return `#${d.toLowerCase()}`;
}

/** '#rrggbb' as "r g b", the way Revit's colour dialog shows it. */
export const rgbText = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');

/** The most a legend row can be see-through, in percent: past it the elements could hardly be seen, yet still be clicked. */
export const MAX_TRANSPARENCY = 90;

/** A transparency in percent, as Revit's Surface Transparency: a whole number from 0 (solid) to MAX_TRANSPARENCY; 0 for anything else. */
export function cleanTransparency(v) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(MAX_TRANSPARENCY, Math.max(0, Math.round(n))) : 0;
}

/** What is picked for row i of a scheme (a colour, or a transparency; nothing: taken away), in what is kept for its parameter: name -> that. */
export function pickRow(scheme, i, kept, what) {
  for (const name of Object.keys(kept)) if (scheme.rowOf(name) === i) delete kept[name];
  if (what) for (const name of scheme.entries[i].names) kept[name] = what;
}

// What was picked in the legend for a parameter's values: { colours: value -> '#rrggbb', transparency:
// value -> percent } (either may be missing). What one value has goes together.
const PICKED = ['colours', 'transparency'];
/** Takes away what was picked for value: { colours, transparency }, those it had; null when none was. */
export function takePicked(picked, value) {
  const had = {};
  for (const k of PICKED) if (picked[k] && Object.hasOwn(picked[k], value)) { had[k] = picked[k][value]; delete picked[k][value]; }
  return Object.keys(had).length ? had : null;
}
/** Gives value what takePicked took, in place of what it has. */
export function givePicked(picked, value, had) {
  takePicked(picked, value);
  for (const k of PICKED) if (had[k] !== undefined) (picked[k] ??= {})[value] = had[k];
}
/** Values renamed (names: old -> new, all at once): the old name keeps nothing. Whether anything was picked for one of them. */
export function renamePicked(picked, names) {
  const moved = [...names].map(([from, to]) => [to, takePicked(picked, from)]).filter(([, had]) => had);
  for (const [to, had] of moved) givePicked(picked, to, had);
  return moved.length > 0;
}

/**
 * A legend swatch's CSS background: the colour, and when it is see-through, its lower right half
 * as it is drawn, over a checkerboard (the upper left stays solid, so the colour can still be told).
 */
export function swatchBackground(hex, transparency = 0) {
  const t = cleanTransparency(transparency);
  if (!t) return hex;
  const aa = Math.round(((100 - t) * 255) / 100).toString(16).padStart(2, '0');
  return `linear-gradient(135deg, ${hex} 0 50%, ${hex}${aa} 50% 100%), ` +
    'repeating-conic-gradient(#c4c4c4 0 25%, #ffffff 0 50%) 0 0 / 8px 8px';
}
