// Property sets for the tests, written the way Civil 3D keeps them in a DWG (src/dwg/propsets.js):
// packed numbers, and the texts and handles apart from them. All of it made up.

const V = 80;   // the version stamp in every record
class Bits {
  constructor() { this.s = ''; }
  raw(n, bytes) { for (let i = 0; i < bytes; i++) this.s += ((n >>> (8 * i)) & 255).toString(2).padStart(8, '0'); return this; }
  b(x) { this.s += x ? '1' : '0'; return this; }
  bs(n) { if (n === 0) this.s += '10'; else if (n === 256) this.s += '11'; else if (n < 256) { this.s += '01'; this.raw(n, 1); } else { this.s += '00'; this.raw(n, 2); } return this; }
  bl(n) { if (n === 0) this.s += '10'; else if (n > 0 && n < 256) { this.s += '01'; this.raw(n, 1); } else { this.s += '00'; this.raw(n, 4); } return this; }
  bd(x) {
    if (x === 0) this.s += '10'; else if (x === 1) this.s += '01'; else {
      this.s += '00';
      const u = new Uint8Array(8); new DataView(u.buffer).setFloat64(0, x, true);
      for (const c of u) this.raw(c, 1);
    }
    return this;
  }
  stamps(n) { for (let i = 0; i < n; i++) this.bs(V); return this; }
  head(cls) { return this.bs(256).bs(cls).stamps(2); }
}
const record = (w, texts, handles = []) => ({ bits: Uint8Array.from(w.s, Number), texts, handles });
export const TEXT = 8, REAL = 5, LONG = 3;
const put = (w, texts, type, x) => { w.bs(type); if (type === TEXT) texts.push(x); else if (type === REAL) w.bd(x); else if (type === LONG) w.bl(x); };

/** A set's record: values [[id, kind, type, value]]. */
export function setRecord(def, values) {
  const w = new Bits().stamps(1).head(1001).raw(0, 1).b(0).stamps(3).bl(values.length), texts = ['', ''];
  for (const [id, kind, type, x] of values) {
    texts.push('', '');
    w.head(1006).bl(id).bs(kind);
    put(w, texts, type, x);
    w.b(0).stamps(2).bl(0).bl(0);
  }
  texts.push('');
  w.b(0).stamps(2);
  return record(w, texts, [0x10, def]);
}
/** A definition's: props [{ id, kind, type, name, description, sources? }], for the classes it applies to. */
export function defRecord(props, applies = ['AcDb3dSolid']) {
  const w = new Bits().stamps(1).head(1002).raw(0, 1).b(0).stamps(1).bl(props.length).stamps(2).bl(props.length), texts = ['', '', ''];
  for (const p of props) {
    texts.push(p.description ?? '', p.name);
    w.head(1007).bl(p.id).bs(p.kind).b(!!p.sources);
    if (p.sources) { w.bl(p.sources.length); for (const s of p.sources) { w.bl(s); texts.push('AcDb3dSolid', 'AecQueryAcDb3dSolid', p.name); } }
    put(w, texts, p.type, p.type === TEXT ? '' : 0);
    w.b(0).stamps(2).bl(0).bl(0);
    for (const x of '0000001110') w.b(x === '1');
    texts.push('', '');
  }
  w.bl(applies.length);
  texts.push(...applies);
  for (const x of '010000001100000000000') w.b(x === '1');
  w.stamps(2);
  return record(w, texts);
}

export const PROPS = [
  { id: 0, kind: 2, type: TEXT, name: 'Corridor' }, { id: 1, kind: 1, type: REAL, name: 'Station start', description: 'in feet' },
  { id: 2, kind: 1, type: REAL, name: 'Station end' }, { id: 3, kind: 2, type: TEXT, name: 'Code' }, { id: 5, kind: 0, type: LONG, name: 'Layer no' },
  { id: 6, kind: 2, type: TEXT, name: 'Volume', sources: [300] },
];
export const VALUES = [[0, 2, TEXT, 'Road A'], [1, 1, REAL, 0], [2, 1, REAL, 123.456], [3, 2, TEXT, ''], [5, 0, LONG, 1200]];

/** A drawing's root dictionary and an entity with sets, as acad-ts gives them. */
export function drawing(defs, sets) {
  const dict = (name, items) => ({ name, objectName: 'DICTIONARY', [Symbol.iterator]: () => items[Symbol.iterator]() });
  const defObjects = defs.map(([handle, name, r]) => ({ handle, name, pbRecord: r }));
  const doc = { rootDictionary: dict('ROOT', [dict('AEC_PROPERTY_SET_DEFS', defObjects)]) };
  return { doc, entity: { xDictionary: dict('X', [dict('AEC_PROPERTY_SETS', sets.map((r) => ({ handle: 1, pbRecord: r })))]) } };
}
