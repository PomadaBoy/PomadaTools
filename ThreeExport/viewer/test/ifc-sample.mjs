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

// ---------- an IFC 4.3 alignment and nothing else ----------
// Millimetres and degrees; the axis starts at E 7,412,500 N 4,900,250 (state-grid size); the
// alignment is placed 1 m up. Horizontal: a line 100 m at 30°, an arc R 200 m to the left 50 m,
// a clothoid 40 m from R 200 m left to straight. Vertical: 2 % for 80 m from 50 m high, a
// parabola 60 m to -1 %, then -1 % to the end at 190 m. A station referent 20 m along says
// 1+020, so the start is 1+000.
const deg = Math.PI / 180;
const ALIGN = { x: 7412500, y: 4900250, dir: 30 * deg, line: 100, arcR: 200, arc: 50, spiral: 40 };
const arcStart = [ALIGN.x + ALIGN.line * Math.cos(ALIGN.dir), ALIGN.y + ALIGN.line * Math.sin(ALIGN.dir)];
const arcEndDir = ALIGN.dir + ALIGN.arc / ALIGN.arcR;
const arcEnd = [
  arcStart[0] + ALIGN.arcR * (Math.sin(arcEndDir) - Math.sin(ALIGN.dir)),
  arcStart[1] - ALIGN.arcR * (Math.cos(arcEndDir) - Math.cos(ALIGN.dir)),
];
// the clothoid's end by the trapezoid rule on 0.1 mm steps: not the viewer's own way of doing it
const spiralEnd = (() => {
  let x = arcEnd[0], y = arcEnd[1];
  const n = 400000, h = ALIGN.spiral / n, k0 = 1 / ALIGN.arcR;
  const head = (s) => arcEndDir + k0 * s - (k0 * s * s) / (2 * ALIGN.spiral);
  for (let i = 0; i < n; i++) {
    const a = head(i * h), b = head((i + 1) * h);
    x += (h / 2) * (Math.cos(a) + Math.cos(b));
    y += (h / 2) * (Math.sin(a) + Math.sin(b));
  }
  return [x, y];
})();

export const SAMPLE_ALIGNMENT = {
  name: 'Road axis', station: 1000, length: 190,
  // world coordinates (metres, Z up) at some distances along; heights with the 1 m placement
  at: [
    { s: 0, p: [ALIGN.x, ALIGN.y, 51] },
    { s: 100, p: [...arcStart, 51 + 1.6 + 0.02 * 20 - (0.03 * 20 * 20) / 120] },
    { s: 150, p: [...arcEnd, 51 + 1.6 + 1.2 - 0.9 - 0.01 * 10] },
    { s: 190, p: [...spiralEnd, 51 + 1.6 + 1.2 - 0.9 - 0.01 * 50] },
  ],
};

// With deck: two slabs along it, 10 m wide and 0.5 m thick, their tops 50 m high: one on the line
// from 40 to 80 m along (1+040 to 1+080), one along the chord of the arc from 110 to 140 m along.
const onAxis = (s) => (s <= ALIGN.line
  ? [ALIGN.x + s * Math.cos(ALIGN.dir), ALIGN.y + s * Math.sin(ALIGN.dir)]
  : [arcStart[0] + ALIGN.arcR * (Math.sin(ALIGN.dir + (s - ALIGN.line) / ALIGN.arcR) - Math.sin(ALIGN.dir)),
    arcStart[1] - ALIGN.arcR * (Math.cos(ALIGN.dir + (s - ALIGN.line) / ALIGN.arcR) - Math.cos(ALIGN.dir))]);
export const SAMPLE_DECK = {
  slabs: [{ name: 'Deck A', from: 40, to: 80 }, { name: 'Deck B', from: 110, to: 140 }].map((d) => ({ ...d, a: onAxis(d.from), b: onAxis(d.to), width: 10, thick: 0.5 })),
  /** The arc's centre (world, metres), and the point s metres along the axis. */
  centre: [arcStart[0] - ALIGN.arcR * Math.sin(ALIGN.dir), arcStart[1] + ALIGN.arcR * Math.cos(ALIGN.dir)],
  onAxis,
};

export function sampleAlignmentIfc({ deck = false } = {}) {
  const mm = (v) => (v * 1000).toFixed(6);
  const L = [];
  const add = (n, text) => L.push(`#${n}=${text};`);
  const g = (n) => `'0PBA${String(n).padStart(18, '0')}'`;
  add(1, "IFCPERSON($,'Tester',$,$,$,$,$,$)");
  add(2, "IFCORGANIZATION($,'PB',$,$,$)");
  add(3, 'IFCPERSONANDORGANIZATION(#1,#2,$)');
  add(4, "IFCAPPLICATION(#2,'1.0','PB Viewer tests','PBT')");
  add(5, 'IFCOWNERHISTORY(#3,#4,$,.ADDED.,$,$,$,0)');
  add(10, 'IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)');
  add(11, 'IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)');
  add(12, 'IFCDIMENSIONALEXPONENTS(0,0,0,0,0,0,0)');
  add(13, 'IFCMEASUREWITHUNIT(IFCPLANEANGLEMEASURE(0.0174532925199433),#11)');
  add(14, "IFCCONVERSIONBASEDUNIT(#12,.PLANEANGLEUNIT.,'DEGREE',#13)");
  add(15, 'IFCUNITASSIGNMENT((#10,#14))');
  add(20, 'IFCCARTESIANPOINT((0.,0.,0.))');
  add(21, 'IFCDIRECTION((0.,0.,1.))');
  add(22, 'IFCDIRECTION((1.,0.,0.))');
  add(23, 'IFCAXIS2PLACEMENT3D(#20,#21,#22)');
  add(24, "IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#23,$)");
  add(30, `IFCPROJECT(${g(30)},#5,'Alignment sample',$,$,$,$,(#24),#15)`);
  add(31, 'IFCCARTESIANPOINT((0.,0.,1000.))');
  add(32, 'IFCAXIS2PLACEMENT3D(#31,#21,#22)');
  add(33, 'IFCLOCALPLACEMENT($,#32)');
  add(40, `IFCALIGNMENT(${g(40)},#5,'${SAMPLE_ALIGNMENT.name}',$,$,#33,$,$)`);
  add(41, `IFCRELAGGREGATES(${g(41)},#5,$,$,#30,(#40))`);
  // horizontal
  add(50, `IFCALIGNMENTHORIZONTAL(${g(50)},#5,$,$,$,$,$)`);
  const hseg = (n, p, dirDeg, r0, r1, len, type) => {
    add(n, `IFCCARTESIANPOINT((${mm(p[0])},${mm(p[1])}))`);
    add(n + 1, `IFCALIGNMENTHORIZONTALSEGMENT($,$,#${n},${dirDeg.toFixed(12)},${mm(r0)},${mm(r1)},${mm(len)},$,.${type}.)`);
    add(n + 2, `IFCALIGNMENTSEGMENT(${g(n + 2)},#5,$,$,$,$,$,#${n + 1})`);
    return n + 2;
  };
  const h = [
    hseg(51, [ALIGN.x, ALIGN.y], 30, 0, 0, ALIGN.line, 'LINE'),
    hseg(54, arcStart, 30, ALIGN.arcR, ALIGN.arcR, ALIGN.arc, 'CIRCULARARC'),
    hseg(57, arcEnd, arcEndDir / deg, ALIGN.arcR, 0, ALIGN.spiral, 'CLOTHOID'),
    hseg(60, spiralEnd, arcEndDir / deg + (ALIGN.spiral / ALIGN.arcR / 2) / deg, 0, 0, 0, 'LINE'),
  ];
  add(63, `IFCRELNESTS(${g(63)},#5,$,$,#50,(${h.map((n) => `#${n}`).join(',')}))`);
  // vertical
  add(70, `IFCALIGNMENTVERTICAL(${g(70)},#5,$,$,$,$,$)`);
  const vseg = (n, start, len, height, g0, g1, type) => {
    add(n, `IFCALIGNMENTVERTICALSEGMENT($,$,${mm(start)},${mm(len)},${mm(height)},${g0},${g1},$,.${type}.)`);
    add(n + 1, `IFCALIGNMENTSEGMENT(${g(n + 1)},#5,$,$,$,$,$,#${n})`);
    return n + 1;
  };
  const v = [
    vseg(71, 0, 80, 50, 0.02, 0.02, 'CONSTANTGRADIENT'),
    vseg(73, 80, 60, 51.6, 0.02, -0.01, 'PARABOLICARC'),
    vseg(75, 140, 50, 51.9, -0.01, -0.01, 'CONSTANTGRADIENT'),
    vseg(77, 190, 0, 51.4, -0.01, -0.01, 'CONSTANTGRADIENT'),
  ];
  add(79, `IFCRELNESTS(${g(79)},#5,$,$,#70,(${v.map((n) => `#${n}`).join(',')}))`);
  // a station referent 20 m along: 1+020
  add(80, 'IFCPOLYLINE((#81,#82))');
  add(81, 'IFCCARTESIANPOINT((0.,0.))');
  add(82, 'IFCCARTESIANPOINT((1000.,0.))');
  add(83, 'IFCPOINTBYDISTANCEEXPRESSION(IFCLENGTHMEASURE(20000.),$,$,$,#80)');
  add(84, 'IFCAXIS2PLACEMENTLINEAR(#83,$,$)');
  add(85, 'IFCLINEARPLACEMENT(#33,#84,$)');
  add(86, `IFCREFERENT(${g(86)},#5,'Km 1+020',$,$,#85,$,.STATION.)`);
  add(87, "IFCPROPERTYSINGLEVALUE('Station',$,IFCLENGTHMEASURE(1020000.),$)");
  add(88, `IFCPROPERTYSET(${g(88)},#5,'Pset_Stationing',$,(#87))`);
  add(89, `IFCRELDEFINESBYPROPERTIES(${g(89)},#5,$,$,(#86),#88)`);
  add(90, `IFCRELNESTS(${g(90)},#5,$,$,#40,(#50,#70,#86))`);
  if (deck) {
    add(200, 'IFCLOCALPLACEMENT($,#23)');
    add(201, `IFCSITE(${g(201)},#5,'Site',$,$,#200,$,$,.ELEMENT.,$,$,$,$,$)`);
    add(202, `IFCRELAGGREGATES(${g(202)},#5,$,$,#30,(#201))`);
    const slabs = SAMPLE_DECK.slabs.map((d, k) => {
      const n = 210 + 20 * k;
      const L = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]), u = [(d.b[0] - d.a[0]) / L, (d.b[1] - d.a[1]) / L];
      add(n, `IFCCARTESIANPOINT((${mm(L / 2)},0.))`);
      add(n + 1, `IFCAXIS2PLACEMENT2D(#${n},$)`);
      add(n + 2, `IFCRECTANGLEPROFILEDEF(.AREA.,$,#${n + 1},${mm(L)},${mm(d.width)})`);
      add(n + 3, `IFCEXTRUDEDAREASOLID(#${n + 2},#23,#21,${mm(d.thick)})`);
      add(n + 4, `IFCSHAPEREPRESENTATION(#24,'Body','SweptSolid',(#${n + 3}))`);
      add(n + 5, `IFCPRODUCTDEFINITIONSHAPE($,$,(#${n + 4}))`);
      add(n + 6, `IFCCARTESIANPOINT((${mm(d.a[0])},${mm(d.a[1])},${mm(50 - d.thick)}))`);
      add(n + 7, `IFCDIRECTION((${u[0].toFixed(15)},${u[1].toFixed(15)},0.))`);
      add(n + 8, `IFCAXIS2PLACEMENT3D(#${n + 6},#21,#${n + 7})`);
      add(n + 9, `IFCLOCALPLACEMENT(#200,#${n + 8})`);
      add(n + 10, `IFCSLAB(${g(n + 10)},#5,'${d.name}',$,$,#${n + 9},#${n + 5},$,.FLOOR.)`);
      return n + 10;
    });
    add(260, `IFCRELCONTAINEDINSPATIALSTRUCTURE(${g(260)},#5,$,$,(${slabs.map((n) => `#${n}`).join(',')}),#201)`);
  }
  return [
    'ISO-10303-21;', 'HEADER;',
    "FILE_DESCRIPTION(('ViewDefinition [Alignment-basedView]'),'2;1');",
    "FILE_NAME('alignment.ifc','2026-12-08T12:00:00',(''),(''),'PB Viewer tests','PB Viewer tests','');",
    "FILE_SCHEMA(('IFC4X3_ADD2'));", 'ENDSEC;', 'DATA;', ...L, 'ENDSEC;', 'END-ISO-10303-21;', '',
  ].join('\n');
}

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
