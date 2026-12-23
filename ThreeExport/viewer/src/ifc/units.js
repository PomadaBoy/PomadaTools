// IFC units and values. web-ifc gives the geometry in metres already; property and quantity
// values are in the file's own units (lengths often in millimetres). These take them to
// metres, m², m³ and kg with the file's IfcUnitAssignment, and make the text shown for them.
// Any other measure (a pressure, a force, a U-value) stays in the unit the file has it in, which
// is written after it: "30 MPa". Pure: testable in Node.

const PREFIX = {
  EXA: 1e18, PETA: 1e15, TERA: 1e12, GIGA: 1e9, MEGA: 1e6, KILO: 1e3, HECTO: 1e2, DECA: 1e1,
  DECI: 1e-1, CENTI: 1e-2, MILLI: 1e-3, MICRO: 1e-6, NANO: 1e-9, PICO: 1e-12, FEMTO: 1e-15, ATTO: 1e-18,
};
// SI unit names that are not the SI base of their kind: gram (the base is the kilogram)
const NAME_FACTOR = { GRAM: 1e-3 };
// how many times the prefix counts: a square millimetre is (10^-3)^2 m²
const POWER = { AREAUNIT: 2, VOLUMEUNIT: 3 };

/** Measure types (web-ifc's value names) -> the unit kind they are in, and the symbol shown. */
export const MEASURES = {
  IFCLENGTHMEASURE: ['LENGTHUNIT', 'm'],
  IFCPOSITIVELENGTHMEASURE: ['LENGTHUNIT', 'm'],
  IFCNONNEGATIVELENGTHMEASURE: ['LENGTHUNIT', 'm'],
  IFCAREAMEASURE: ['AREAUNIT', 'm²'],
  IFCVOLUMEMEASURE: ['VOLUMEUNIT', 'm³'],
  IFCMASSMEASURE: ['MASSUNIT', 'kg'],
  IFCPLANEANGLEMEASURE: ['PLANEANGLEUNIT', '°'],
  IFCPOSITIVEPLANEANGLEMEASURE: ['PLANEANGLEUNIT', '°'],
};

const SYMBOLS = { LENGTHUNIT: 'm', AREAUNIT: 'm²', VOLUMEUNIT: 'm³', MASSUNIT: 'kg', PLANEANGLEUNIT: '°' };
const enumValue = (v) => (v && typeof v === 'object' ? v.value : v);

const PREFIX_TEXT = {
  EXA: 'E', PETA: 'P', TERA: 'T', GIGA: 'G', MEGA: 'M', KILO: 'k', HECTO: 'h', DECA: 'da',
  DECI: 'd', CENTI: 'c', MILLI: 'm', MICRO: 'µ', NANO: 'n', PICO: 'p', FEMTO: 'f', ATTO: 'a',
};
const NAME_TEXT = {
  METRE: 'm', SQUARE_METRE: 'm²', CUBIC_METRE: 'm³', GRAM: 'g', SECOND: 's', AMPERE: 'A', KELVIN: 'K', DEGREE_CELSIUS: '°C',
  MOLE: 'mol', CANDELA: 'cd', RADIAN: 'rad', STERADIAN: 'sr', HERTZ: 'Hz', NEWTON: 'N', PASCAL: 'Pa', JOULE: 'J', WATT: 'W',
  COULOMB: 'C', VOLT: 'V', FARAD: 'F', OHM: 'Ω', SIEMENS: 'S', WEBER: 'Wb', TESLA: 'T', HENRY: 'H', LUMEN: 'lm', LUX: 'lx',
  BECQUEREL: 'Bq', GRAY: 'Gy', SIEVERT: 'Sv',
};
const POWER_TEXT = { 1: '', 2: '²', 3: '³', 4: '⁴' };

/** The unit kind a measure type is in: IFCPRESSUREMEASURE -> PRESSUREUNIT. */
const kindOf = (type) => (MEASURES[type]?.[0] ?? (type === 'IFCTHERMALCONDUCTIVITYMEASURE' ? 'THERMALCONDUCTANCEUNIT' : type.replace(/^IFC(.*)MEASURE$/, '$1UNIT')));

/** A unit line's own kind: LENGTHUNIT …, MONETARYUNIT for a currency. */
const kindOfUnit = (unit) => enumValue(unit?.UnitType) ?? (unit?.Currency != null ? 'MONETARYUNIT' : null);

/** A unit line as it is written: "MPa", "kg/m³", "W/(m²·K)", "EUR", a converted one's own name; '' when it can't be told. */
export function unitText(unit, line) {
  if (!unit) return '';
  if (unit.Currency != null) return String(enumValue(unit.Currency) ?? '');
  if (Array.isArray(unit.Elements)) {
    // IfcDerivedUnit: units multiplied, each to a power
    const over = [], under = [];
    for (const r of unit.Elements) {
      const el = line(r?.value), name = unitText(line(el?.Unit?.value), line), power = numberOf(el?.Exponent);
      if (!name || !Number.isInteger(power) || !power || !(Math.abs(power) in POWER_TEXT)) return '';
      (power > 0 ? over : under).push(name + POWER_TEXT[Math.abs(power)]);
    }
    if (!over.length && !under.length) return '';
    return (over.join('·') || '1') + (under.length ? `/${under.length > 1 ? `(${under.join('·')})` : under[0]}` : '');
  }
  const name = String(enumValue(unit.Name) ?? '');
  if (unit.ConversionFactor || !(name in NAME_TEXT)) return name;
  return (PREFIX_TEXT[enumValue(unit.Prefix)] ?? '') + NAME_TEXT[name];
}

/**
 * The factor to SI of one unit line (IfcSIUnit or IfcConversionBasedUnit), given a way to
 * read referenced lines. Unknown units count as 1.
 */
export function unitFactor(unit, line) {
  if (!unit) return 1;
  if (unit.ConversionFactor) {
    // IfcConversionBasedUnit: so many of another unit (a foot is 0.3048 metres, a degree π/180 radians)
    const mwu = line(unit.ConversionFactor.value);
    const value = numberOf(mwu?.ValueComponent);
    const base = mwu?.UnitComponent ? unitFactor(line(mwu.UnitComponent.value), line) : 1;
    return Number.isFinite(value) ? value * base : 1;
  }
  const kind = enumValue(unit.UnitType);
  const prefix = PREFIX[enumValue(unit.Prefix)] ?? 1;
  const name = NAME_FACTOR[enumValue(unit.Name)] ?? 1;
  return Math.pow(prefix, POWER[kind] ?? 1) * name;
}

/**
 * unit kind (LENGTHUNIT ...) -> factor to SI, from the IfcUnitAssignment's units; and in `text`
 * how each kind's unit is written.
 */
export function unitFactors(units, line) {
  const out = { text: {} };
  for (const u of units ?? []) {
    const kind = kindOfUnit(u);
    if (kind && !(kind in out)) { out[kind] = unitFactor(u, line); out.text[kind] = unitText(u, line); }
  }
  return out;
}

/** The same with one value's own unit in place of the file's for its kind; `own`: that kind. */
export function withUnit(factors, unit, line) {
  const kind = kindOfUnit(unit);
  if (!kind) return factors;
  return { ...factors, [kind]: unitFactor(unit, line), text: { ...factors.text, [kind]: unitText(unit, line) }, own: kind };
}

/** The number in an IFC value ({ value } or a real's { _representationValue }), else NaN. */
export function numberOf(v) {
  if (v == null) return NaN;
  if (typeof v === 'number') return v;
  if (typeof v === 'object') {
    if (typeof v._representationValue === 'number') return v._representationValue;
    if (typeof v.value === 'number') return v.value;
    if (v._internalValue != null) return Number(v._internalValue);
    if (typeof v.value === 'string' && v.value.trim() !== '' && /^[-+]?[\d.]+(e[-+]?\d+)?$/i.test(v.value.trim())) return Number(v.value);
  }
  return NaN;
}

/** Up to six decimals, without trailing zeros: 0.25, 2.4, 1234.5. */
export const fmt = (n) => String(Number(n.toFixed(6)));

/**
 * One IFC value as { text, number }: lengths, areas, volumes, masses and angles in SI (with their
 * symbol), other measures in the file's unit (with it), booleans as Yes / No, labels as they are.
 * number is set for numeric values, in the unit of the text.
 * factors: from unitFactors(); kindOf: overrides the measure type's unit kind (quantities).
 */
export function readValue(v, factors, kind = null) {
  if (v == null) return { text: '', number: undefined };
  if (Array.isArray(v)) {
    const parts = v.map((x) => readValue(x, factors, kind));
    return { text: parts.map((p) => p.text).filter(Boolean).join(', '), number: undefined };
  }
  const type = typeof v === 'object' ? String(v.name ?? '').toUpperCase() : '';
  if (type === 'IFCBOOLEAN' || type === 'IFCLOGICAL') {
    const t = String(v.value).toUpperCase().replace(/\./g, '');
    return { text: t === 'T' || t === 'TRUE' ? 'Yes' : t === 'F' || t === 'FALSE' ? 'No' : 'Unknown', number: undefined };
  }
  const n = numberOf(v);
  const measure = MEASURES[type], numeric = type === '' || /MEASURE|INTEGER|REAL|NUMBER|COUNT/.test(type);
  // (a plain number with a unit of its own is in that)
  const own = factors?.own, k = kind ?? measure?.[0] ?? (numeric && own && SYMBOLS[own] ? own : undefined);
  if (Number.isFinite(n) && (k || numeric)) {
    if (!k) {
      const unit = factors?.text?.[/MEASURE$/.test(type) ? kindOf(type) : own] ?? '';
      return { text: unit ? `${fmt(n)} ${unit}` : fmt(n), number: n };
    }
    let si = n * (factors?.[k] ?? 1);
    if (k === 'PLANEANGLEUNIT') si = (si * 180) / Math.PI;   // shown in degrees
    const symbol = measure?.[1] ?? SYMBOLS[k] ?? '';
    return { text: symbol ? `${fmt(si)} ${symbol}` : fmt(si), number: si };
  }
  const raw = typeof v === 'object' ? v.value : v;
  return { text: raw == null ? '' : String(raw), number: undefined };
}

/** Quantity lines: the attribute holding the value and the unit kind it is in. */
export const QUANTITIES = {
  IfcQuantityLength: ['LengthValue', 'LENGTHUNIT'],
  IfcQuantityArea: ['AreaValue', 'AREAUNIT'],
  IfcQuantityVolume: ['VolumeValue', 'VOLUMEUNIT'],
  IfcQuantityWeight: ['WeightValue', 'MASSUNIT'],
  IfcQuantityCount: ['CountValue', null],
  IfcQuantityTime: ['TimeValue', null],
  IfcQuantityNumber: ['NumberValue', null],
};
