// IFC units and values. web-ifc gives the geometry in metres already; property and quantity
// values are in the file's own units (lengths often in millimetres). These take them to
// metres, m², m³ and kg with the file's IfcUnitAssignment, and make the text shown for them.
// Pure: testable in Node.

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

const enumValue = (v) => (v && typeof v === 'object' ? v.value : v);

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

/** unit kind (LENGTHUNIT ...) -> factor to SI, from the IfcUnitAssignment's units. */
export function unitFactors(units, line) {
  const out = {};
  for (const u of units ?? []) {
    const kind = enumValue(u?.UnitType);
    if (kind && !(kind in out)) out[kind] = unitFactor(u, line);
  }
  return out;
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
 * One IFC value as { text, number }: measures in SI (with their symbol), booleans as Yes / No,
 * labels as they are. number is set for numeric values (in SI for measures).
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
  const measure = MEASURES[type];
  const k = kind ?? measure?.[0];
  if (Number.isFinite(n) && (k || type === '' || /MEASURE|INTEGER|REAL|NUMBER|COUNT/.test(type))) {
    if (!k) return { text: fmt(n), number: n };
    let si = n * (factors?.[k] ?? 1);
    if (k === 'PLANEANGLEUNIT') si = (si * 180) / Math.PI;   // shown in degrees
    const symbol = measure?.[1] ?? { LENGTHUNIT: 'm', AREAUNIT: 'm²', VOLUMEUNIT: 'm³', MASSUNIT: 'kg', PLANEANGLEUNIT: '°' }[k] ?? '';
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
