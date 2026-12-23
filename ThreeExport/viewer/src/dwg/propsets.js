// The property sets of a drawing's entities (AEC property sets: Civil 3D's Corridor Shape
// Information and the like, AutoCAD Architecture's, and the user's own), from a DWG. acad-ts leaves
// them undecoded and Autodesk does not document how they are kept, so this was worked out from a
// real drawing (Civil 3D, 2018 format) and is strict about it: a set is read only when every
// record in it is where it should be, its data and its texts come out exactly to the end, and its
// values fit the definition's properties. One that does not is named, never guessed at.
//
// An entity's extension dictionary has AEC_PROPERTY_SETS, with one AecDbPropertySet for each set:
// the values by property number, and a handle to the definition (an AEC_PROPERTY_SET_DEF in the
// drawing's AEC_PROPERTY_SET_DEFS, named there), which has the properties' names. Each is a row of
// AutoCAD's packed numbers, its texts apart in a stream of their own, in order, and its handles in
// another. Every class in it starts with 256, its number and the AEC version twice.
// Pure: testable in Node.

const SET = 1001, DEFINITION = 1002, VALUE = 1006, PROPERTY = 1007;
// how a value is kept: Windows' variant types (VT_EMPTY, VT_I2, VT_I4, VT_R8, VT_BSTR)
const EMPTY = 0, SHORT = 2, LONG = 3, REAL = 5, TEXT = 8;

/**
 * Has acad-ts's DWG reader keep the records of property sets and their definitions, on the
 * objects it makes for them, as pbRecord: { bits (0 or 1 each), texts, handles }; null where they
 * cannot be told apart (before AutoCAD 2007 the texts are in among the numbers).
 */
export function keepPropertySets(acad) {
  const proto = acad.DwgObjectReader?.prototype;
  const read = proto?._readUnknownNonGraphicalObject;
  if (!read || proto.pbPropertySets) return;
  proto._readUnknownNonGraphicalObject = function (cls) {
    const template = read.call(this, cls);
    if (/^(AecDbPropertySet|AEC_PROPERTY_SET_DEF)$/.test(cls?.dxfName ?? '')) {
      let record = null;
      try { record = recordOf(this); } catch { record = null; }
      template.cadObject.pbRecord = record;
    }
    return template;
  };
  proto.pbPropertySets = true;
}

/** The rest of the object the reader is at. The text stream ends with its length (16 bits) and a flag. */
function recordOf(reader) {
  const data = reader._objectReader, text = reader._textReader;
  if (!text || text === data || text.isEmpty) return null;
  const start = data.positionInBits(), textStart = text.positionInBits(), textEnd = reader._objectDataEndInBits - 17;
  // (a text stream of 4 kB or more has a longer length: none of these records is near that)
  if (!(textStart >= start && textEnd > textStart && textEnd - textStart < 0x8000)) return null;
  const bits = new Uint8Array(textStart - start);
  for (let i = 0; i < bits.length; i++) bits[i] = data.readBit() ? 1 : 0;
  const texts = [];
  while (text.positionInBits() < textEnd) texts.push(text.readVariableText());
  if (text.positionInBits() !== textEnd) return null;
  const handles = [];
  try { for (let i = 0; i < 2; i++) handles.push(Number(reader._handlesReader.handleReference())); } catch { /* a definition may have none */ }
  return { bits, texts, handles };
}

/** Reads a record's fields in order; throws where one is not what it should be. */
class Fields {
  constructor({ bits, texts }) { this.bits = bits; this.texts = texts; this.i = 0; this.t = 0; }
  bit() { if (this.i >= this.bits.length) throw new Error('ends early'); return this.bits[this.i++]; }
  bytes(n) {
    const out = new Uint8Array(n);
    for (let k = 0; k < n; k++) for (let b = 7; b >= 0; b--) out[k] |= this.bit() << b;
    return new DataView(out.buffer);
  }
  /** A packed 16-bit number: 2 bits say whether it follows whole, in a byte, or is 0 or 256. */
  short() {
    switch (this.bit() * 2 + this.bit()) {
      case 0: return this.bytes(2).getInt16(0, true);
      case 1: return this.bytes(1).getUint8(0);
      case 2: return 0;
      default: return 256;
    }
  }
  /** A packed 32-bit number. */
  long() {
    switch (this.bit() * 2 + this.bit()) {
      case 0: return this.bytes(4).getInt32(0, true);
      case 1: return this.bytes(1).getUint8(0);
      case 2: return 0;
      default: throw new Error('no such number');
    }
  }
  /** A packed double. */
  real() {
    switch (this.bit() * 2 + this.bit()) {
      case 0: return this.bytes(8).getFloat64(0, true);
      case 1: return 1;
      case 2: return 0;
      default: throw new Error('no such number');
    }
  }
  text() { if (this.t >= this.texts.length) throw new Error('no text'); return this.texts[this.t++]; }
  skipTexts(n) { for (let k = 0; k < n; k++) this.text(); }
  is(value) { if (this.short() !== value) throw new Error(`not ${value}`); }
  /** The version stamp (the first of them says which) n times. */
  stamps(n) { for (let k = 0; k < n; k++) if (this.version === undefined) this.version = this.short(); else this.is(this.version); }
  head(cls) { this.is(256); this.is(cls); this.stamps(2); }
  /** A value of a variant type. */
  value(type) {
    switch (type) {
      case EMPTY: return null;
      case SHORT: return this.short();
      case LONG: return this.long();
      case REAL: { const x = this.real(); if (!Number.isFinite(x)) throw new Error('no number'); return x; }
      case TEXT: return this.text();
      default: throw new Error(`a type not known: ${type}`);
    }
  }
  end() { if (this.i !== this.bits.length || this.t !== this.texts.length) throw new Error('something left'); }
}

const whole = (read) => (record) => {
  if (!record) return null;
  try { return read(new Fields(record), record); } catch { return null; }
};

/** A set: { definition (its handle), values: [{ id, kind, value }] }; null when it cannot be read for certain. */
export const readSet = whole((f, { handles }) => {
  f.stamps(1);
  f.head(SET);
  f.bytes(1); f.bit();
  f.skipTexts(2);
  f.stamps(3);
  const values = [];
  for (let n = f.long(); n > 0; n--) {
    f.head(VALUE);
    f.skipTexts(2);
    const id = f.long(), kind = f.short(), value = f.value(f.short());
    values.push({ id, kind, value });
    f.bit();
    f.stamps(2);
    f.long(); f.long();
  }
  f.bit();
  f.stamps(2);
  f.text();
  f.end();
  // its entity's handle, then the definition's
  if (!(handles[1] > 0)) return null;
  return { definition: handles[1], values };
});

/**
 * A definition's properties, by number: { name, kind, automatic (worked out by Civil 3D when it is
 * looked at, not kept) }; null when it cannot be read for certain.
 */
export const readDefinition = whole((f) => {
  f.stamps(1);
  f.head(DEFINITION);
  f.bytes(1); f.bit();
  f.skipTexts(3);
  f.stamps(1);
  const count = f.long();
  f.stamps(2);
  if (f.long() !== count) return null;
  const properties = new Map();
  for (let n = count; n > 0; n--) {
    f.head(PROPERTY);
    const id = f.long(), kind = f.short(), automatic = f.bit() === 1;
    f.text(); // its description
    const name = f.text();
    // an automatic one: the classes it is asked of, each with what is asked
    if (automatic) for (let k = f.long(); k > 0; k--) { f.long(); f.skipTexts(3); }
    f.value(f.short()); // its default
    f.bit();
    f.stamps(2);
    f.long(); f.long();
    for (let k = 0; k < 10; k++) f.bit();
    f.skipTexts(2);
    if (!name || properties.has(id)) return null;
    properties.set(id, { name, kind, automatic });
  }
  // the classes it is for; then settings of its own, to two stamps at the end
  f.skipTexts(f.long());
  for (let k = 0; k < 21; k++) f.bit();
  f.stamps(2);
  f.end();
  return properties;
});

const items = (c) => (c && typeof c[Symbol.iterator] === 'function' ? [...c].map((v) => (Array.isArray(v) ? v[1] : v)) : []);
const named = (dictionary, name) => items(dictionary).find((o) => o?.name === name);

/**
 * A drawing's way to its entities' property sets: a function of an entity, giving { sets: [{ name,
 * values: [[property, text or number]] }], unread: [names of those left out, "unnamed" without
 * one] }. Values not filled in are left out, and automatic ones.
 */
export function propertySets(doc) {
  const definitions = new Map();
  for (const o of items(named(doc.rootDictionary, 'AEC_PROPERTY_SET_DEFS'))) {
    if (o?.handle !== undefined) definitions.set(Number(o.handle), { name: o.name, properties: readDefinition(o.pbRecord) });
  }
  return (entity) => {
    const out = { sets: [], unread: [] };
    if (!entity.xDictionary) return out;
    for (const o of items(named(entity.xDictionary, 'AEC_PROPERTY_SETS'))) {
      const set = readSet(o?.pbRecord);
      // (one that cannot be read may still say whose it is)
      const definition = definitions.get(set?.definition ?? o?.pbRecord?.handles?.[1]);
      const values = set && definition?.properties ? valuesOf(set, definition.properties) : null;
      if (!values) out.unread.push(definition?.name ?? 'unnamed');
      else if (values.length) out.sets.push({ name: definition.name, values });
    }
    return out;
  };
}

/** A set's values by its properties' names; null when they do not fit the definition. */
function valuesOf(set, properties) {
  const out = [];
  for (const { id, kind, value } of set.values) {
    const p = properties.get(id);
    if (!p || p.kind !== kind) return null;
    if (!p.automatic && value !== null && value !== '') out.push([p.name, value]);
  }
  return out;
}
