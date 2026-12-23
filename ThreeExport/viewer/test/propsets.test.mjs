// AEC property sets of a drawing's entities (src/dwg/propsets.js), on
// records written in propsets-sample.mjs the way Civil 3D keeps them in a DWG.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSet, readDefinition, propertySets, keepPropertySets } from '../src/dwg/propsets.js';
import { setRecord, defRecord, drawing, PROPS, VALUES, TEXT, REAL } from './propsets-sample.mjs';

test('a property set and its definition, read whole', () => {
  assert.deepEqual(readSet(setRecord(0x20, VALUES)), {
    definition: 0x20, values: [{ id: 0, kind: 2, value: 'Road A' }, { id: 1, kind: 1, value: 0 }, { id: 2, kind: 1, value: 123.456 }, { id: 3, kind: 2, value: '' }, { id: 5, kind: 0, value: 1200 }],
  });
  assert.deepEqual(readSet(setRecord(0x20, [])), { definition: 0x20, values: [] });
  const def = readDefinition(defRecord(PROPS, ['AcDb3dSolid', 'AcDbBody']));
  assert.deepEqual([...def.entries()].map(([id, p]) => [id, p.name, p.kind, p.automatic]), [
    [0, 'Corridor', 2, false], [1, 'Station start', 1, false], [2, 'Station end', 1, false], [3, 'Code', 2, false], [5, 'Layer no', 0, false], [6, 'Volume', 2, true],
  ]);
  assert.equal(readDefinition(defRecord([])).size, 0);
});

test('anything but the whole of it is not read: a bit or a text more or less, another class, a type not known', () => {
  const good = () => setRecord(0x20, VALUES);
  const cut = good(); cut.bits = cut.bits.slice(0, -1);
  const more = good(); more.bits = Uint8Array.from([...more.bits, 0]);
  const text = good(); text.texts = [...text.texts, 'x'];
  const less = good(); less.texts = less.texts.slice(0, -1);
  const other = good(); other.bits[14] ^= 1;   // the class number
  for (const [what, r] of Object.entries({ cut, more, text, less, other })) assert.equal(readSet(r), null, what);
  const w = setRecord(0x20, [[0, 3, 11, true]]);   // yes / no: how it is kept is not known
  assert.equal(readSet(w), null);
  // a bit turned anywhere never gives another value for a number quietly: the set, or nothing, or a text's or number's own bits
  const def = defRecord(PROPS); def.texts = def.texts.slice(1);
  assert.equal(readDefinition(def), null);
  assert.equal(readSet(null), null);
});

test("an entity's sets by name: texts and numbers, empty and automatic ones left out", () => {
  const { doc, entity } = drawing([[0x20, 'Road data', defRecord(PROPS)]], [setRecord(0x20, [...VALUES, [6, 2, TEXT, '?']])]);
  assert.deepEqual(propertySets(doc)(entity), {
    sets: [{ name: 'Road data', values: [['Corridor', 'Road A'], ['Station start', 0], ['Station end', 123.456], ['Layer no', 1200]] }], unread: [],
  });
  assert.deepEqual(propertySets(doc)({}), { sets: [], unread: [] });
  assert.deepEqual(propertySets({})(entity), { sets: [], unread: ['unnamed'] });
});

test('a set that does not fit its definition, or cannot be read, is named, not shown', () => {
  const bad = setRecord(0x20, VALUES); bad.bits = bad.bits.slice(0, -3);
  const kinds = setRecord(0x20, [[0, 1, REAL, 5]]), unknown = setRecord(0x20, [[9, 2, TEXT, 'x']]);
  const broken = defRecord(PROPS); broken.bits = broken.bits.slice(0, 60);
  const { doc, entity } = drawing([[0x20, 'Road data', defRecord(PROPS)], [0x21, 'Broken', broken]],
    [bad, kinds, unknown, setRecord(0x21, []), setRecord(0x99, []), null]);
  const r = propertySets(doc)(entity);
  assert.deepEqual(r.sets, []);
  assert.deepEqual(r.unread, ['Road data', 'Road data', 'Road data', 'Broken', 'unnamed', 'unnamed']);
});

test('the records are kept as the reader passes them: numbers, texts and handles of its three streams', () => {
  const r = setRecord(0x20, VALUES);
  // a reader like acad-ts's: at the set's own data once the common part is read
  class Reader {
    _readUnknownNonGraphicalObject() { return { cadObject: { handle: 7 } }; }
  }
  const acad = { DwgObjectReader: Reader };
  keepPropertySets(acad);
  keepPropertySets(acad);   // once only
  const it = new Reader();
  const start = 1000, textStart = start + r.bits.length;
  let at = start, k = 0, h = 0;
  it._objectReader = { positionInBits: () => at, readBit: () => r.bits[at++ - start] === 1 };
  // each text takes 100 bits here; the stream ends with its size (16 bits) and a flag
  it._textReader = { isEmpty: false, positionInBits: () => textStart + 100 * k, readVariableText: () => r.texts[k++] };
  it._objectDataEndInBits = textStart + 100 * r.texts.length + 17;
  it._handlesReader = { handleReference: () => r.handles[h++] };
  const o = it._readUnknownNonGraphicalObject({ dxfName: 'AecDbPropertySet' }).cadObject;
  assert.deepEqual(readSet(o.pbRecord), readSet(r));
  assert.equal(new Reader()._readUnknownNonGraphicalObject({ dxfName: 'OTHER' }).cadObject.pbRecord, undefined);
  // before AutoCAD 2007 the texts are among the numbers: not known where
  const old = new Reader();
  old._objectReader = old._textReader = it._objectReader;
  assert.equal(old._readUnknownNonGraphicalObject({ dxfName: 'AecDbPropertySet' }).cadObject.pbRecord, null);
});
