// A small IFC4 file with known answers, for the IFC import tests. Lengths in millimetres (so
// property values must be converted), a map conversion to survey coordinates turned by 30°,
// property and quantity sets, a type with its own set, materials, and two beams that use the
// same geometry (a mapped item: one mesh in the .glb).
//
//   wall    4000 × 200 × 3000 mm, NetVolume 2.4 m³ given, Length 4000 mm, type "Basic Wall:Concrete 200"
//   beams   300 × 500 × 6000 mm each, no quantities: computed volume 0.9 m³
//   column  400 × 400 × 3000 mm, Pset_Custom.Offset 250 mm, Count 4
//   survey  E 6612000, N 4707990, H 107 (metres), x axis turned 30° anticlockwise

const guid = (n) => `0PBV${String(n).padStart(18, '0')}`;

export const SAMPLE = {
  survey: { origin: [6612000, 4707990, 107], turnDeg: 30 },
  wall: { size: [4, 0.2, 3], netVolume: 2.4, length: 4 },
  beam: { size: [0.3, 0.5, 6], volume: 0.9 },
  column: { size: [0.4, 0.4, 3], offset: 0.25 },
};

export function sampleIfc({ schema = 'IFC4', mapConversion = true } = {}) {
  const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
  const L = [];
  const add = (n, text) => L.push(`#${n}=${text};`);
  add(1, "IFCPERSON($,'Tester',$,$,$,$,$,$)");
  add(2, "IFCORGANIZATION($,'PB',$,$,$)");
  add(3, 'IFCPERSONANDORGANIZATION(#1,#2,$)');
  add(4, "IFCAPPLICATION(#2,'1.0','PB Viewer tests','PBT')");
  add(5, 'IFCOWNERHISTORY(#3,#4,$,.ADDED.,$,$,$,0)');
  add(10, 'IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)');
  add(11, 'IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)');
  add(12, 'IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)');
  add(13, 'IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)');
  add(14, 'IFCUNITASSIGNMENT((#10,#11,#12,#13))');
  add(15, 'IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
  add(20, 'IFCCARTESIANPOINT((0.,0.,0.))');
  add(21, 'IFCDIRECTION((0.,0.,1.))');
  add(22, 'IFCDIRECTION((1.,0.,0.))');
  add(23, 'IFCAXIS2PLACEMENT3D(#20,#21,#22)');
  add(24, "IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#23,$)");
  add(27, "IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#24,$,.MODEL_VIEW.,$)");
  if (mapConversion) {
    add(25, "IFCPROJECTEDCRS('EPSG:31277','Gauss-Kruger zone 7',$,$,$,$,#15)");
    add(26, `IFCMAPCONVERSION(#24,#25,6612000.,4707990.,107.,${c},${s},1.)`);
  }
  add(30, `IFCPROJECT('${guid(30)}',#5,'Sample project',$,$,$,$,(#24),#14)`);
  add(31, 'IFCLOCALPLACEMENT($,#23)');
  add(32, `IFCSITE('${guid(32)}',#5,'Site',$,$,#31,$,$,.ELEMENT.,$,$,$,$,$)`);
  add(33, 'IFCLOCALPLACEMENT(#31,#23)');
  add(34, `IFCBUILDING('${guid(34)}',#5,'Building',$,$,#33,$,$,.ELEMENT.,$,$,$)`);
  add(35, 'IFCLOCALPLACEMENT(#33,#23)');
  add(36, `IFCBUILDINGSTOREY('${guid(36)}',#5,'Level 1',$,$,#35,$,$,.ELEMENT.,0.)`);
  add(37, `IFCRELAGGREGATES('${guid(37)}',#5,$,$,#30,(#32))`);
  add(38, `IFCRELAGGREGATES('${guid(38)}',#5,$,$,#32,(#34))`);
  add(39, `IFCRELAGGREGATES('${guid(39)}',#5,$,$,#34,(#36))`);

  // wall: x 0..4000, y 0..200, z 0..3000
  add(50, 'IFCCARTESIANPOINT((2000.,100.))');
  add(51, 'IFCAXIS2PLACEMENT2D(#50,$)');
  add(52, 'IFCRECTANGLEPROFILEDEF(.AREA.,$,#51,4000.,200.)');
  add(53, 'IFCEXTRUDEDAREASOLID(#52,#23,#21,3000.)');
  add(54, "IFCSHAPEREPRESENTATION(#27,'Body','SweptSolid',(#53))");
  add(55, 'IFCPRODUCTDEFINITIONSHAPE($,$,(#54))');
  add(56, 'IFCLOCALPLACEMENT(#35,#23)');
  add(57, `IFCWALL('${guid(57)}',#5,'Wall A',$,'Basic Wall:Concrete 200',#56,#55,'1001',.STANDARD.)`);
  add(60, "IFCPROPERTYSINGLEVALUE('IsExternal',$,IFCBOOLEAN(.T.),$)");
  add(61, "IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('EI 60'),$)");
  add(62, `IFCPROPERTYSET('${guid(62)}',#5,'Pset_WallCommon',$,(#60,#61))`);
  add(63, `IFCRELDEFINESBYPROPERTIES('${guid(63)}',#5,$,$,(#57),#62)`);
  add(64, "IFCQUANTITYLENGTH('Length',$,$,4000.,$)");
  add(65, "IFCQUANTITYVOLUME('NetVolume',$,$,2.4,$)");
  add(66, `IFCELEMENTQUANTITY('${guid(66)}',#5,'Qto_WallBaseQuantities',$,$,(#64,#65))`);
  add(67, `IFCRELDEFINESBYPROPERTIES('${guid(67)}',#5,$,$,(#57),#66)`);
  add(70, "IFCPROPERTYSINGLEVALUE('Reference',$,IFCIDENTIFIER('C200'),$)");
  add(71, `IFCPROPERTYSET('${guid(71)}',#5,'Pset_WallTypeCommon',$,(#70))`);
  add(72, `IFCWALLTYPE('${guid(72)}',#5,'Basic Wall:Concrete 200',$,$,(#71),$,$,$,.STANDARD.)`);
  add(73, `IFCRELDEFINESBYTYPE('${guid(73)}',#5,$,$,(#57),#72)`);
  add(80, "IFCMATERIAL('Concrete C30/37',$,$)");
  add(81, `IFCRELASSOCIATESMATERIAL('${guid(81)}',#5,$,$,(#57,#120),#80)`);

  // two beams, one geometry (a representation map), along x at y = 1000 and y = 3000, on top of the wall
  add(90, 'IFCCARTESIANPOINT((0.,0.))');
  add(91, 'IFCAXIS2PLACEMENT2D(#90,$)');
  add(92, 'IFCRECTANGLEPROFILEDEF(.AREA.,$,#91,300.,500.)');
  add(94, 'IFCEXTRUDEDAREASOLID(#92,#23,#21,6000.)');
  add(95, "IFCSHAPEREPRESENTATION(#27,'Body','SweptSolid',(#94))");
  add(96, 'IFCREPRESENTATIONMAP(#23,#95)');
  add(97, 'IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,#20,1.,$)');
  add(98, 'IFCMAPPEDITEM(#96,#97)');
  add(99, "IFCSHAPEREPRESENTATION(#27,'Body','MappedRepresentation',(#98))");
  add(100, 'IFCPRODUCTDEFINITIONSHAPE($,$,(#99))');
  add(101, 'IFCPRODUCTDEFINITIONSHAPE($,$,(#99))');
  add(102, 'IFCCARTESIANPOINT((0.,1000.,3250.))');
  add(104, 'IFCDIRECTION((0.,1.,0.))');
  add(103, 'IFCAXIS2PLACEMENT3D(#102,#22,#104)');
  add(105, 'IFCLOCALPLACEMENT(#35,#103)');
  add(106, `IFCBEAM('${guid(106)}',#5,'Beam 1',$,'Beam 300x500',#105,#100,'2001',.BEAM.)`);
  add(107, 'IFCCARTESIANPOINT((0.,3000.,3250.))');
  add(108, 'IFCAXIS2PLACEMENT3D(#107,#22,#104)');
  add(109, 'IFCLOCALPLACEMENT(#35,#108)');
  add(110, `IFCBEAM('${guid(110)}',#5,'Beam 2',$,'Beam 300x500',#109,#101,'2002',.BEAM.)`);
  add(112, "IFCMATERIAL('Steel S355',$,$)");
  add(113, `IFCRELASSOCIATESMATERIAL('${guid(113)}',#5,$,$,(#106,#110),#112)`);

  // column at x 6000..6400, y 0..400
  add(114, 'IFCCARTESIANPOINT((200.,200.))');
  add(115, 'IFCAXIS2PLACEMENT2D(#114,$)');
  add(116, 'IFCRECTANGLEPROFILEDEF(.AREA.,$,#115,400.,400.)');
  add(117, 'IFCEXTRUDEDAREASOLID(#116,#23,#21,3000.)');
  add(118, "IFCSHAPEREPRESENTATION(#27,'Body','SweptSolid',(#117))");
  add(119, 'IFCPRODUCTDEFINITIONSHAPE($,$,(#118))');
  add(121, 'IFCCARTESIANPOINT((6000.,0.,0.))');
  add(122, 'IFCAXIS2PLACEMENT3D(#121,#21,#22)');
  add(123, 'IFCLOCALPLACEMENT(#35,#122)');
  add(120, `IFCCOLUMN('${guid(120)}',#5,'Column C1',$,'Column 400x400',#123,#119,'3001',.COLUMN.)`);
  add(125, "IFCPROPERTYSINGLEVALUE('Offset',$,IFCLENGTHMEASURE(250.),$)");
  add(126, "IFCPROPERTYSINGLEVALUE('Count',$,IFCINTEGER(4),$)");
  add(127, `IFCPROPERTYSET('${guid(127)}',#5,'Pset_Custom',$,(#125,#126))`);
  add(128, `IFCRELDEFINESBYPROPERTIES('${guid(128)}',#5,$,$,(#120),#127)`);
  add(111, `IFCRELCONTAINEDINSPATIALSTRUCTURE('${guid(111)}',#5,$,$,(#57,#106,#110,#120),#36)`);

  return [
    'ISO-10303-21;', 'HEADER;',
    "FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');",
    "FILE_NAME('sample.ifc','2026-12-08T12:00:00',(''),(''),'PB Viewer tests','PB Viewer tests','');",
    `FILE_SCHEMA(('${schema}'));`, 'ENDSEC;', 'DATA;', ...L, 'ENDSEC;', 'END-ISO-10303-21;', '',
  ].join('\n');
}
