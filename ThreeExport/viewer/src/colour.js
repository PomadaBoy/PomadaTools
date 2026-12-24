// Colour by parameter: pure logic, testable in Node. The viewer turns each entry's
// tone into a colour from the page's CSS tokens (--cb-s1 ... in template.html).
//
// Values: one colour per distinct value. The SLOTS most common get the page's palette
//   (fixed slot order, tones s1..s8); the others get generated colours (x1, x2 ...), which
//   anyone can change in the legend. Past MAX_VALUES the rest fold into "Other" (grey).
// Range:  numbers in up to BINS steps with about as many elements each, on a one-hue
//   ramp, light (low) to dark (high). Equal-width steps would put nearly everything in
//   the first step whenever one element is much bigger than the rest.
import { parseNumber, NONE } from './filter.js';
import { unitOf } from './text.js';
import { unitScale, written } from './units.js';
import { readDate, dayNumber, dayOfNumber } from './dates.js';

export const SLOTS = 8;
export const BINS = 4;          // the light-theme ramp has four steps that stay distinct
export const MAX_VALUES = 250;  // values with their own colour; a longer legend would not be read
export const OTHER = 'Other';
export const NOT_A_NUMBER = 'Not a number';

const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
// A number as Revit writes one: "8.53 m³", "1,5", "1 234,5", "-3", "25.0280". Codes such as
// "5.1.3" and sizes such as "25 x 40" are text: after the number comes no digit
// but a unit's own ("12 m3", "2400 kg/m3").
const NUMBER_VALUE = /^\s*[-+−]?(?:\d{1,3}(?:[,. ' ]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?|[.,]\d+)(?:\s*(?:[a-zA-Z€$]+\/)?(?:[kcdm]?m|ft|in|yd)[23](?:\/[a-zA-Z]+)?|\s*[^\d\s.,][^\d]*)?\s*$/;

/** The number in a value written as a number (with or without a unit); NaN for anything else. */
export function numberOf(key) {
  return NUMBER_VALUE.test(key) ? parseNumber(key.replace(/(\d)[ ' ](?=\d{3}\b)/g, '$1')) : NaN;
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

/**
 * The unit written after the numbers ("8.53 m³" -> "m³"): the one most elements have (counts), when
 * all of them can be turned into it ("3000 mm" beside "4 m"). { unit, scale(key): what a value's number
 * is multiplied by }; unit '' when they can't be, or some have none: the numbers as they are.
 */
function commonUnit(keys, counts) {
  const units = new Map();
  for (const k of keys) units.set(unitOf(k), (units.get(unitOf(k)) ?? 0) + counts.get(k));
  const unit = [...units].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  const scales = new Map([...units.keys()].map((u) => [u, u && unit ? unitScale(u, unit) : u === unit ? 1 : null]));
  return [...scales.values()].includes(null) ? { unit: '', scale: () => 1 } : { unit, scale: (key) => scales.get(unitOf(key)) };
}

/** Items that have at least one of the keys. */
const countItems = (items, keys) => items.filter((it) => (Array.isArray(it) ? it : [it]).some((k) => keys.has(k))).length;

/** Rounds for a legend label: enough decimals to tell neighbouring bounds apart. */
export const formatBound = (x, step) => written(x, boundPlaces(step), true);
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
 *
 * Returns {
 *   kind: 'values' | 'range', canRange,
 *   entries: [{ label, tone, count, keys?: [..] (Other), lo?, hi? (range) }],
 *   entryOf(key) -> index into entries,
 *   nameNow(name) -> the label now of the step of a range that was called so before; undefined for none (range only)
 * }
 * tones: 's1'..'s8', 'x1'.. (generated: extraColour), 'q1'..'q4', 'other', 'none'.
 */
export function colourScheme(rawItems, mode = 'auto', { order = null, dates = false } = {}) {
  const items = rawItems.map((it) => (Array.isArray(it)
    ? [...new Set(it.map(valueKey))].filter((k) => k !== NONE)
    : valueKey(it)));
  const counts = new Map();
  for (const it of items) {
    for (const k of new Set(Array.isArray(it) ? (it.length ? it : [NONE]) : [it])) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const keys = [...counts.keys()].filter((k) => k !== NONE);
  const scale = dates === true ? { day: dayOf, label: dayOfNumber } : dates || null;
  const nums = new Map();
  for (const k of keys) {
    const n = scale ? scale.day(k) : numberOf(k);
    if (Number.isFinite(n)) nums.set(k, n);
  }
  const distinctNums = new Set(nums.values()).size;
  // range needs two different numbers
  const canRange = distinctNums >= 2;
  const allNumeric = keys.length > 0 && nums.size === keys.length;
  const kind = mode === 'range' && canRange ? 'range'
    : mode === 'auto' && canRange && allNumeric && (scale || keys.length > SLOTS) ? 'range' : 'values';

  const entries = [];
  let nameNow;
  const index = new Map();
  const add = (entry, ks) => {
    entries.push(entry);
    for (const k of ks) index.set(k, entries.length - 1);
  };

  if (kind === 'values') {
    // the most common values get the palette, the next ones generated colours, each group in
    // natural order; all are shown in natural order. A list's values: in the list's order.
    const rank = order ? new Map(order.map((v, i) => [valueKey(v), i])) : null;
    const inOrder = scale ? (a, b) => ((nums.get(a) ?? Infinity) - (nums.get(b) ?? Infinity)) || natural(a, b) : natural;   // dates: in time
    const sorter = rank ? (a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity) || natural(a, b) : inOrder;
    const byCount = rank ? [...keys].sort(sorter) : [...keys].sort((a, b) => counts.get(b) - counts.get(a) || inOrder(a, b));
    const tone = new Map();
    byCount.slice(0, SLOTS).sort(sorter).forEach((k, i) => tone.set(k, `s${i + 1}`));
    byCount.slice(SLOTS, MAX_VALUES).sort(sorter).forEach((k, i) => tone.set(k, `x${i + 1}`));
    for (const k of [...tone.keys()].sort(sorter)) add({ label: k, tone: tone.get(k), count: counts.get(k) }, [k]);
    const rest = byCount.slice(MAX_VALUES).sort(sorter);
    if (rest.length) {
      const n = countItems(items, new Set(rest));
      add({ label: OTHER, tone: 'other', count: n, keys: rest.map((k) => ({ label: k, count: counts.get(k) })) }, rest);
    }
  } else {
    const { unit, scale: turn } = scale ? { unit: '', scale: () => 1 } : commonUnit([...nums.keys()], counts);
    const suffix = unit ? ` ${unit}` : '';
    for (const [k, n] of nums) nums.set(k, n * turn(k));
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
    // labels: the smallest and largest number in each step
    const named = (bin, bound) => { const lo = bound(bin.lo), hi = bound(bin.hi); return (lo === hi ? lo : `${lo} – ${hi}`) + (scale ? '' : suffix); };
    for (const bin of bins) bin.label = named(bin, scale ? scale.label : (x) => formatBound(x, step));
    if (!scale || dates === true) {
      const before = scale ? oldDay : oldBound(step);
      // (a browser and the next one may set thousands apart with another space or apostrophe)
      const alike = (name) => name.replace(/[\u00a0\u2009\u202f]/g, ' ').replace(/’/g, "'");
      let old = null;
      nameNow = (name) => (old ??= new Map(REGIONS.flatMap((r) => bins.map((bin) => [alike(named(bin, (x) => before(x, r))), bin.label])).reverse())).get(alike(name));   // (this computer's region counts first)
    }
    for (const bin of bins) {
      const ks = bin.keys;
      delete bin.keys;
      add(bin, ks);
    }
    const text = keys.filter((k) => !nums.has(k)).sort(natural);
    if (text.length) {
      const n = countItems(items, new Set(text));
      add({ label: NOT_A_NUMBER, tone: 'other', count: n, keys: text.map((k) => ({ label: k, count: counts.get(k) })) }, text);
    }
  }
  if (counts.has(NONE)) add({ label: NONE, tone: 'none', count: counts.get(NONE) }, [NONE]);
  return { kind, canRange, entries, entryOf: (value) => index.get(valueKey(value)) ?? index.get(NONE) ?? -1, ...(nameNow && { nameNow }) };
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
