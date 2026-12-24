// A drawing for the tests, made with acad-ts's own writers (no drawing of anyone's is needed):
// one of each thing the reader knows. dwg.test.mjs reads it; dwg-page.test.mjs opens it in the page.
import * as acad from '@node-projects/acad-ts';

const { XYZ } = acad;

/** A drawing with one of each thing the reader knows, moved by (dx, dy). */
export function makeDrawing({ dx = 0, dy = 0, units = 6 } = {}) {
  const doc = new acad.CadDocument();
  doc.header.insUnits = units;
  const layer = (name, colour) => { const l = new acad.Layer(name); l.color = new acad.Color(colour); doc.layers.add(l); return l; };
  const walls = layer('WALLS', 1), terrain = layer('TERRAIN', 3), off = layer('OFF', 5), frozen = layer('FROZEN', 6);
  off.isOn = false;
  frozen.layerFlags = 1;
  const add = (e, l) => { if (l) e.layer = l; doc.entities.add(e); return e; };
  const p = (x, y, z = 0) => new XYZ(x + dx, y + dy, z);

  add(new acad.Line(p(0, 0), p(10, 0)), walls);
  const circle = add(new acad.Circle(new XYZ(-5 - dx, 5 + dy, 0), 2)); // its normal down: x is mirrored
  circle.normal = new XYZ(0, 0, -1);
  const lw = new acad.LwPolyline([new acad.XY(dx, dy), new acad.XY(2 + dx, dy)]);
  lw.vertices[0].bulge = 1;
  lw.elevation = 7;
  add(lw, terrain);
  add(new acad.Polyline3D([p(0, 0, 0), p(0, 0, 5)]), terrain);
  const face = new acad.Face3D();
  face.firstCorner = p(0, 0, 1); face.secondCorner = p(1, 0, 1); face.thirdCorner = p(1, 1, 1); face.fourthCorner = p(0, 1, 1);
  add(face, terrain);
  add(new acad.Point(p(1, 2, 3)), terrain);
  add(new acad.Line(p(0, 0), p(0, 1)), off);
  const text = new acad.TextEntity(); text.value = 'note'; text.insertPoint = p(0, 0);
  add(text, walls);

  // a block with its base point off its origin, a line on 0 by block, and one on a frozen layer
  const box = new acad.BlockRecord('BOX');
  box.blockEntity.basePoint = new XYZ(1, 1, 0);
  const inner = new acad.Line(new XYZ(1, 1, 0), new XYZ(2, 1, 0));
  inner.color = acad.Color.byBlock;
  box.entities.add(inner);
  const hidden = new acad.Line(new XYZ(1, 1, 0), new XYZ(1, 5, 0));
  hidden.layer = frozen;
  box.entities.add(hidden);
  doc.blockRecords.add(box);
  // a second block with another base point (a DXF used to give every block the last one read)
  const other = new acad.BlockRecord('OTHER');
  other.blockEntity.basePoint = new XYZ(50, 0, 0);
  other.entities.add(new acad.Line(new XYZ(50, 0, 0), new XYZ(51, 0, 0)));
  doc.blockRecords.add(other);
  const ins = new acad.Insert(box);
  ins.insertPoint = p(100, 0);
  ins.rotation = Math.PI / 2;
  ins.xScale = 2; ins.yScale = 2; ins.zScale = 2;
  ins.color = new acad.Color(3);
  add(ins, walls);
  const ins2 = new acad.Insert(other);
  ins2.insertPoint = p(200, 0);
  add(ins2, walls);
  return doc;
}

/**
 * A drawing with one object that has this many lines of 1 m saved with it (its proxy graphics), the
 * first half red, the others blue: a proxy entity, which acad-ts writes and reads as it reads a
 * Civil 3D object.
 */
export function makeBigObjectDrawing(lines) {
  const doc = new acad.CadDocument();
  doc.header.insUnits = 6;
  const object = new acad.ProxyEntity();
  object.version = acad.ACadVersion.AC1032;
  const colour = (index) => object.proxyGeometries.push(new acad.ProxyScalarGeometry(acad.GraphicsType.SubentColor, index));
  for (let i = 0; i < lines; i++) {
    if (i === 0) colour(1);
    if (i === lines / 2) colour(5);
    // (its record as a file has it, two points: acad-ts is slow to make so many)
    const x = i % 1000, y = Math.floor(i / 1000), record = new DataView(new ArrayBuffer(52));
    record.setInt32(0, 2, true);
    [x, y, 0, x, y, 1].forEach((v, k) => record.setFloat64(4 + 8 * k, v, true));
    object.proxyGeometries.push(new acad.ProxyRawGeometry(acad.GraphicsType.Polyline, new Uint8Array(record.buffer)));
  }
  doc.entities.add(object);
  return doc;
}

export function dxfBytes(doc) {
  const chunks = [];
  acad.DxfWriter.writeToStream({ write: (s) => chunks.push(s) }, doc, false);
  return new TextEncoder().encode(chunks.join(''));
}
export const dwgBytes = (doc) => acad.DwgWriter.writeToBuffer(doc);
