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

// ---------- awkward shapes, quantities and units ----------
// Millimetres; pressures in N/mm² (MPa). A site with a terrain of its own (an open sheet), and in
// its storey, with what the viewer should make of each:
export const SHAPES = {
  'Door, a leaf mirrored': { volume: 2, source: 'computed' },          // two leaves of 1 m³, the second its mirror image
  'Loose sheet': {},                                                    // 4 × 4 m, one face: no volume
  'Wall without an end face': { volume: 2.4, source: 'computed' },      // 4 × 0.2 × 3 m, the face at one end left out
  'Wall with an opening volume': { volume: 2.4, source: 'computed' },   // OpeningVolume 0.3 m³ is not its own
  'Wall measured in litres': { volume: 2.4, source: 'IFC' },            // NetVolume 2400 dm³, Length 4 m, each with its Unit
  'Wall measured as nothing': { volume: 2.4, source: 'computed' },      // NetVolume 0
  'Stair with a shape': { volume: 0.25, source: 'computed' },           // holds a railing assembly without one, which holds a handrail
  Handrail: { volume: 0.25, source: 'computed' },
};
export function sampleShapesIfc() {
  const L = [], add = (n, text) => L.push(`#${n}=${text};`), g = (n) => `'0PBS${String(n).padStart(18, '0')}'`;
  add(1, "IFCPERSON($,'Tester',$,$,$,$,$,$)");
  add(2, "IFCORGANIZATION($,'PB',$,$,$)");
  add(3, 'IFCPERSONANDORGANIZATION(#1,#2,$)');
  add(4, "IFCAPPLICATION(#2,'1.0','PB Viewer tests','PBT')");
  add(5, 'IFCOWNERHISTORY(#3,#4,$,.ADDED.,$,$,$,0)');
  add(10, 'IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)');
  add(11, 'IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)');
  add(12, 'IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)');
  add(13, 'IFCSIUNIT(*,.PRESSUREUNIT.,.MEGA.,.PASCAL.)');
  add(14, 'IFCUNITASSIGNMENT((#10,#11,#12,#13,#19))');
  add(15, 'IFCSIUNIT(*,.POWERUNIT.,$,.WATT.)');
  add(16, 'IFCDERIVEDUNITELEMENT(#15,1)');
  add(17, 'IFCDERIVEDUNITELEMENT(#11,-1)');
  add(18, 'IFCDERIVEDUNITELEMENT(#9,-1)');
  add(9, 'IFCSIUNIT(*,.THERMODYNAMICTEMPERATUREUNIT.,$,.KELVIN.)');
  add(19, 'IFCDERIVEDUNIT((#16,#17,#18),.THERMALTRANSMITTANCEUNIT.,$)');
  add(20, 'IFCCARTESIANPOINT((0.,0.,0.))');
  add(21, 'IFCDIRECTION((0.,0.,1.))');
  add(22, 'IFCDIRECTION((1.,0.,0.))');
  add(23, 'IFCAXIS2PLACEMENT3D(#20,#21,#22)');
  add(24, "IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#23,$)");
  add(30, `IFCPROJECT(${g(30)},#5,'Shapes',$,$,$,$,(#24),#14)`);
  add(31, 'IFCLOCALPLACEMENT($,#23)');
  const shape = (n, kind, items) => {
    add(n, `IFCSHAPEREPRESENTATION(#24,'Body','${kind}',(${items.map((i) => `#${i}`).join(',')}))`);
    add(n + 1, `IFCPRODUCTDEFINITIONSHAPE($,$,(#${n}))`);
    return n + 1;
  };
  const mesh = (n, points, triangles) => {
    add(n, `IFCCARTESIANPOINTLIST3D((${points.map((p) => `(${p.map((v) => v.toFixed(3)).join(',')})`).join(',')}))`);
    add(n + 1, `IFCTRIANGULATEDFACESET(#${n},$,.F.,(${triangles.map((t) => `(${t.join(',')})`).join(',')}),$)`);
    return shape(n + 2, 'Tessellation', [n + 1]);
  };
  const block = (n, x, y, dx, dy, dz) => {
    add(n, `IFCCARTESIANPOINT((${(x + dx / 2).toFixed(1)},${(y + dy / 2).toFixed(1)}))`);
    add(n + 1, `IFCAXIS2PLACEMENT2D(#${n},$)`);
    add(n + 2, `IFCRECTANGLEPROFILEDEF(.AREA.,$,#${n + 1},${dx.toFixed(1)},${dy.toFixed(1)})`);
    add(n + 3, `IFCEXTRUDEDAREASOLID(#${n + 2},#23,#21,${dz.toFixed(1)})`);
    return n + 3;
  };
  const terrain = mesh(40, [[-9000, -9000, 100], [9000, -9000, 900], [9000, 9000, 100], [-9000, 9000, 700]], [[1, 2, 3], [1, 3, 4]]);
  add(32, `IFCSITE(${g(32)},#5,'Site',$,$,#31,#${terrain},$,.ELEMENT.,$,$,$,$,$)`);
  add(34, `IFCBUILDING(${g(34)},#5,'Building',$,$,#31,$,$,.ELEMENT.,$,$,$)`);
  add(36, `IFCBUILDINGSTOREY(${g(36)},#5,'Level 1',$,$,#31,$,$,.ELEMENT.,0.)`);
  add(37, `IFCRELAGGREGATES(${g(37)},#5,$,$,#30,(#32))`);
  add(38, `IFCRELAGGREGATES(${g(38)},#5,$,$,#32,(#34))`);
  add(39, `IFCRELAGGREGATES(${g(39)},#5,$,$,#34,(#36))`);

  // the door: one leaf mapped twice, the second time mirrored in x
  shape(60, 'SweptSolid', [block(50, 1000, 0, 1000, 1000, 1000)]);
  add(62, 'IFCREPRESENTATIONMAP(#23,#60)');
  add(63, 'IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,#20,1.,$)');
  add(64, 'IFCMAPPEDITEM(#62,#63)');
  add(65, 'IFCDIRECTION((-1.,0.,0.))');
  add(66, 'IFCDIRECTION((0.,1.,0.))');
  add(67, 'IFCCARTESIANTRANSFORMATIONOPERATOR3D(#65,#66,#20,1.,#21)');
  add(68, 'IFCMAPPEDITEM(#62,#67)');
  add(72, `IFCDOOR(${g(72)},#5,'Door, a leaf mirrored',$,$,#31,#${shape(70, 'MappedRepresentation', [64, 68])},$,1000.,2000.,$,$,$)`);
  add(80, `IFCBUILDINGELEMENTPROXY(${g(80)},#5,'Loose sheet',$,$,#31,#${mesh(73, [[0, 5000, 2000], [4000, 5000, 2000], [4000, 9000, 2000], [0, 9000, 2000]], [[1, 2, 3], [1, 3, 4]])},$,$)`);
  const w = [[0, 0, 0], [4000, 0, 0], [4000, 200, 0], [0, 200, 0], [0, 0, 3000], [4000, 0, 3000], [4000, 200, 3000], [0, 200, 3000]].map(([x, y, z]) => [x, y - 3000, z]);
  add(90, `IFCWALL(${g(90)},#5,'Wall without an end face',$,$,#31,#${mesh(83, w, [[1, 3, 2], [1, 4, 3], [5, 6, 7], [5, 7, 8], [1, 2, 6], [1, 6, 5], [3, 4, 8], [3, 8, 7], [4, 1, 5], [4, 5, 8]])},$,.STANDARD.)`);

  const wall = (n, name, y, quantities) => {
    add(n + 6, `IFCWALL(${g(n + 6)},#5,'${name}',$,$,#31,#${shape(n + 4, 'SweptSolid', [block(n, 0, y, 4000, 200, 3000)])},$,.STANDARD.)`);
    quantities.forEach((q, i) => add(n + 7 + i, q));
    add(n + 9, `IFCELEMENTQUANTITY(${g(n + 9)},#5,'Qto_WallBaseQuantities',$,$,(${quantities.map((_, i) => `#${n + 7 + i}`).join(',')}))`);
    add(n + 10, `IFCRELDEFINESBYPROPERTIES(${g(n + 10)},#5,$,$,(#${n + 6}),#${n + 9})`);
    return n + 6;
  };
  add(98, 'IFCSIUNIT(*,.VOLUMEUNIT.,.DECI.,.CUBIC_METRE.)');
  add(99, 'IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
  const walls = [
    wall(100, 'Wall with an opening volume', -5000, ["IFCQUANTITYVOLUME('OpeningVolume',$,$,0.3,$)"]),
    wall(120, 'Wall measured in litres', -7000, ["IFCQUANTITYVOLUME('NetVolume',$,#98,2400.,$)", "IFCQUANTITYLENGTH('Length',$,#99,4.,$)"]),
    wall(140, 'Wall measured as nothing', -9000, ["IFCQUANTITYVOLUME('NetVolume',$,$,0.,$)"]),
  ];
  // a strength in the file's unit, one with a unit of its own, a U-value, a list with a unit, a plain number in cm
  add(160, "IFCPROPERTYSINGLEVALUE('Strength',$,IFCPRESSUREMEASURE(30.),$)");
  add(161, 'IFCSIUNIT(*,.PRESSUREUNIT.,.KILO.,.PASCAL.)');
  add(162, "IFCPROPERTYSINGLEVALUE('Wind',$,IFCPRESSUREMEASURE(0.5),#161)");
  add(163, "IFCPROPERTYSINGLEVALUE('ThermalTransmittance',$,IFCTHERMALTRANSMITTANCEMEASURE(0.24),$)");
  add(164, "IFCPROPERTYLISTVALUE('Layers',$,(IFCLENGTHMEASURE(0.1),IFCLENGTHMEASURE(0.2)),#99)");
  add(165, 'IFCSIUNIT(*,.LENGTHUNIT.,.CENTI.,.METRE.)');
  add(166, "IFCPROPERTYSINGLEVALUE('Cover',$,IFCREAL(3.5),#165)");
  add(167, "IFCPROPERTYSINGLEVALUE('Ratio',$,IFCRATIOMEASURE(0.8),$)");
  add(170, `IFCPROPERTYSET(${g(170)},#5,'Pset_Test',$,(#160,#162,#163,#164,#166,#167))`);
  add(171, `IFCRELDEFINESBYPROPERTIES(${g(171)},#5,$,$,(#${walls[0]}),#170)`);

  add(190, `IFCSTAIR(${g(190)},#5,'Stair with a shape',$,$,#31,#${shape(184, 'SweptSolid', [block(180, 5000, 0, 500, 500, 1000)])},$,$)`);
  add(191, `IFCELEMENTASSEMBLY(${g(191)},#5,'Railing assembly',$,$,#31,$,$,$,$)`);
  add(206, `IFCMEMBER(${g(206)},#5,'Handrail',$,$,#31,#${shape(204, 'SweptSolid', [block(200, 6000, 0, 500, 500, 1000)])},$,$)`);
  add(192, `IFCRELAGGREGATES(${g(192)},#5,$,$,#190,(#191))`);
  add(193, `IFCRELAGGREGATES(${g(193)},#5,$,$,#191,(#206))`);
  add(210, `IFCRELCONTAINEDINSPATIALSTRUCTURE(${g(210)},#5,$,$,(#72,#80,#90,${walls.map((n) => `#${n}`).join(',')},#190),#36)`);
  return [
    'ISO-10303-21;', 'HEADER;', "FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');",
    "FILE_NAME('shapes.ifc','2026-12-23T12:00:00',(''),(''),'PB Viewer tests','PB Viewer tests','');",
    "FILE_SCHEMA(('IFC4'));", 'ENDSEC;', 'DATA;', ...L, 'ENDSEC;', 'END-ISO-10303-21;', '',
  ].join('\n');
}

// ---------- round shapes ----------
// What each is by hand, from its radius (metres): the volume, and the whole outside where it is
// simple. The file gives no volume. In millimetres, feet or metres, in IFC2X3, IFC4 or IFC4X3_ADD2.
const { PI } = Math;
const tube = (r, h, i = 0) => ({ volume: PI * (r * r - i * i) * h, surface: 2 * PI * (r + i) * h + 2 * PI * (r * r - i * i) });
const ringWall = (r, t, angle, h) => ({ volume: angle * r * t * h, surface: 2 * angle * r * h + 2 * t * h + 2 * angle * r * t });   // r: to its middle
export const ROUND = {
  'Round column': tube(0.5, 4),
  Pipe: tube(0.5, 4, 0.4),
  'Bar, a swept disk': tube(0.5, 10),
  'Cylinder, CSG': tube(0.5, 4),
  'Thin bar': tube(0.008, 6),
  'Column used again 1': tube(0.3, 3),
  'Column used again 2': tube(0.3, 3),
  'Column used again, scaled': tube(0.6, 6),
  'Curved wall': ringWall(20, 0.3, PI / 2, 3),
  'Curved deck': ringWall(300, 12, 0.2, 1),
  'Slab with a round hole': { volume: 4 * 4 * 0.3 - PI * 0.25 * 0.3, surface: 2 * (16 - PI * 0.25) + 16 * 0.3 + PI * 0.3 },
  'Slab with a round void': { volume: 4 * 4 * 0.3 - PI * 0.25 * 0.3, surface: 2 * (16 - PI * 0.25) + 16 * 0.3 + PI * 0.3 },
  'Pile cut by an opening': tube(0.5, 8),   // 10 m long, its top 2 m cut off
  'Pile notched by an opening': { volume: PI * 0.25 * 10 - PI * 0.125 * 2, surface: PI * 10 + 2 * PI * 0.25 - PI + 2 },   // half of it cut away over the top 2 m
  'Column cut by a slant': { volume: PI * 0.25 * 3, surface: PI * 3 + PI * 0.25 * (1 + Math.SQRT2) },   // 4 m high, cut at 45° through 3 m at its middle
  Revolved: tube(0.5, 2),
  'Column of two half circles': tube(0.035, 1.2),
  'Column of an ellipse': { volume: PI * 0.5 * 0.25 * 4, surface: 4 * PI * (2.25 - Math.sqrt(1.75 * 1.25)) + 2 * PI * 0.125 },
};
/** With openings: true, elements with very many of them. */
export const OPENINGS = {
  'Deck with 40 round holes': { volume: (20 * 10 - 40 * PI * 0.04) * 0.3, surface: 2 * (200 - 40 * PI * 0.04) + 60 * 0.3 + 40 * PI * 0.4 * 0.3 },
  'Round slab with 14 round holes': { volume: PI * (36 - 14 * 0.04) * 0.3, surface: 2 * PI * (36 - 14 * 0.04) + 2 * PI * 6 * 0.3 + 14 * PI * 0.4 * 0.3 },   // its outline one arc all the way round
  'Tower with 14 round windows': { volume: PI * (25 - 4.6 ** 2) * 20 - 14 * roundWindow(5, 4.6, 0.5) },
  'Wall with 14 windows': { volume: (90 - 14) * 0.2, surface: 2 * (90 - 14) + 2 * 33 * 0.2 + 14 * 4 * 0.2 },
  'Layer of a wall with 14 round openings': { volume: (90 - 14 * PI * 0.25) * 0.2, surface: 2 * (90 - 14 * PI * 0.25) + 2 * 33 * 0.2 + 14 * PI * 0.2 },
};
/**
 * With sections: true, bars of 6 m of each section: what the file says of it (mm, a slope in %), its corners by hand, anticlockwise ([x, y, the radius there], mm),
 * and what the steel tables have (cm²: EN 10365, EN 10056-1, DIN 1025-1, 1026-1 and 1024), where they have it. A sloped flange has its thickness halfway
 * between its edge and the web's middle, that of a U at half its width.
 */
const iCorners = (b, h, s, t, r, e = 0, k = 0) => { const X = b / 2, Y = h / 2, d = s / 2, f = Y - t + (k * b) / 4, w = Y - t - k * (b / 4 - d); return [[-X, -Y], [X, -Y], [X, -f, e], [d, -w, r], [d, w, r], [X, f, e], [X, Y], [-X, Y], [-X, f, e], [-d, w, r], [-d, -w, r], [-X, -f, e]]; };
const lCorners = (h, b, t, r, e) => [[-b / 2, -h / 2], [b / 2, -h / 2], [b / 2, t - h / 2, e], [t - b / 2, t - h / 2, r], [t - b / 2, h / 2, e], [-b / 2, h / 2]];
const uCorners = (h, b, s, t, r, e = 0, k = 0) => { const X = b / 2, Y = h / 2, f = Y - t + k * X, w = Y - t - k * (X - s); return [[-X, -Y], [X, -Y], [X, -f, e], [s - X, -w, r], [s - X, w, r], [X, f, e], [X, Y], [-X, Y]]; };
const cCorners = (h, b, s, c, r) => { const X = b / 2, Y = h / 2, o = r && r + s; return [[-X, -Y, o], [X, -Y, o], [X, c - Y], [X - s, c - Y], [X - s, s - Y, r], [s - X, s - Y, r], [s - X, Y - s, r], [X - s, Y - s, r], [X - s, Y - c], [X, Y - c], [X, Y, o], [-X, Y, o]]; };
const zCorners = (h, b, s, t, r, e) => { const X = b - s / 2, Y = h / 2, d = s / 2; return [[-d, -Y], [X, -Y], [X, t - Y, e], [d, t - Y, r], [d, Y], [-X, Y], [-X, Y - t, e], [-d, Y - t, r]]; };
const box4 = (b, h, r) => [[-b / 2, -h / 2, r], [b / 2, -h / 2, r], [b / 2, h / 2, r], [-b / 2, h / 2, r]];
/** T 100: its web 11 mm at half its height, its flange 11 mm halfway out, both 2 % sloped: where the two slopes meet. */
const T100 = (() => { const k = 0.02, x = (5.5 + k * (50 - 11 + k * 25)) / (1 + k * k), y = 50 - 11 - k * (25 - x); return [[5.5 - k * 50, -50, 3], [x, y, 11], [50, 39 + k * 25, 5.5], [50, 50], [-50, 50], [-50, 39 + k * 25, 5.5], [-x, y, 11], [k * 50 - 5.5, -50, 3]]; })();
export const SECTIONS = {
  'HEA 300': { ifc: ['IShape', 300, 290, 8.5, 14, 27], corners: iCorners(300, 290, 8.5, 14, 27), table: 112.5 },
  'HEA 300, turned and beside its axis': { ifc: ['IShape', 300, 290, 8.5, 14, 27], at: [400, -200, 0.6, 0.8], corners: iCorners(300, 290, 8.5, 14, 27), table: 112.5 },
  'HEA 300 without its fillets': { ifc: ['IShape', 300, 290, 8.5, 14, null], corners: iCorners(300, 290, 8.5, 14, 0) },
  'HEB 300': { ifc: ['IShape', 300, 300, 11, 19, 27], corners: iCorners(300, 300, 11, 19, 27), table: 149.1 },
  'IPE 300': { ifc: ['IShape', 150, 300, 7.1, 10.7, 15], corners: iCorners(150, 300, 7.1, 10.7, 15), table: 53.81 },
  'I 300': { ifc: ['IShape', 125, 300, 10.8, 16.2, 10.8, 6.5, '14 %'], corners: iCorners(125, 300, 10.8, 16.2, 10.8, 6.5, 0.14), table: 69.0, since: 'IFC4' },   // (IFC2X3 can't say the slope of an I)
  'L 100 x 10': { ifc: ['LShape', 100, 100, 10, 12, 6, null], corners: lCorners(100, 100, 10, 12, 6), table: 19.15 },
  'L 150 x 100 x 10': { ifc: ['LShape', 150, 100, 10, 12, 6, null], corners: lCorners(150, 100, 10, 12, 6), table: 24.2 },
  'L without its fillet': { ifc: ['LShape', 150, 100, 10, null, null, null], corners: lCorners(150, 100, 10, 0, 0) },
  'UPE 300': { ifc: ['UShape', 300, 100, 9.5, 15, 15, null, null], corners: uCorners(300, 100, 9.5, 15, 15), table: 56.6 },
  'UPN 300': { ifc: ['UShape', 300, 100, 10, 16, 16, 8, '8 %'], corners: uCorners(300, 100, 10, 16, 16, 8, 0.08), table: 58.8 },
  'U without its fillets': { ifc: ['UShape', 200, 80, 8, 12, null, null, null], corners: uCorners(200, 80, 8, 12, 0) },
  'T 100': { ifc: ['TShape', 100, 100, 11, 11, 11, 5.5, 3, '2 %', '2 %'], corners: T100, table: 20.9 },
  'T without its fillets': { ifc: ['TShape', 100, 120, 10, 12, null, null, null, null, null], corners: [[-5, -50], [5, -50], [5, 38], [60, 38], [60, 50], [-60, 50], [-60, 38], [-5, 38]] },
  C: { ifc: ['CShape', 200, 80, 3, 20, 5], corners: cCorners(200, 80, 3, 20, 5) },
  'C without its fillets': { ifc: ['CShape', 200, 80, 3, 20, null], corners: cCorners(200, 80, 3, 20, 0) },
  Z: { ifc: ['ZShape', 200, 80, 8, 12, 12, 6], corners: zCorners(200, 80, 8, 12, 12, 6) },
  'Z without its fillets': { ifc: ['ZShape', 200, 80, 8, 12, null, null], corners: zCorners(200, 80, 8, 12, 0, 0) },
  'Rounded rectangle': { ifc: ['RoundedRectangle', 1000, 1000, 300], corners: box4(1000, 1000, 300) },
  'Rounded rectangle, round at its ends': { ifc: ['RoundedRectangle', 1000, 400, 200], corners: box4(1000, 400, 200) },
  'Tube 200 x 100 x 8': { ifc: ['RectangleHollow', 200, 100, 8, 8, 16], corners: box4(200, 100, 16), hole: box4(184, 84, 8) },
};
/** With sections, in IFC4: bars of 1 m from one section to another, [name, the sizes at its two ends]. */
export const TAPERED = [
  ['Tapered I', ['IShape', 300, 290, 8.5, 14, 27], ['IShape', 300, 490, 8.5, 14, 27]],
  ['Tapered, round at one end', ['RoundedRectangle', 1200, 600, 300], ['RoundedRectangle', 1200, 800, 300]],
  ['Tapered to a round one', ['RoundedRectangle', 1000, 1000, 300], ['RoundedRectangle', 600, 600, 300]],
  ['Tapered I, its edges round at one end', ['IShape', 300, 290, 8.5, 14, 27, 6], ['IShape', 300, 490, 8.5, 14, 27]],
  ['Tapered I, too low for its fillet at one end', ['IShape', 300, 290, 8.5, 14, 27], ['IShape', 300, 80, 8.5, 14, 27]],
];
/** A section by hand from its corners: [its area, m², the way round it, m]: that with sharp corners, less r² (tan(turn / 2) - turn / 2) at each round one, more in an inner one. */
export function byHand(corners) {
  let area = 0, round = 0;
  corners.forEach((b, i) => {
    const a = corners.at(i - 1), c = corners[(i + 1) % corners.length], u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]], r = b[2] ?? 0, turn = Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]), half = Math.abs(turn) / 2;
    area += (b[0] * c[1] - c[0] * b[1]) / 2 - Math.sign(turn) * r * r * (Math.tan(half) - half);
    round += Math.hypot(...v) - 2 * r * (Math.tan(half) - half);
  });
  return [area / 1e6, round / 1e3];
}
/** With whole: true, columns of radius 0.5 m, 4 m high, whose outline is one arc: [from, to, the way of its circle, 'points': trimmed by points, 'both': by points and angles]. */
export const WHOLE = {
  'Column from 0 to 2pi': [0, 2 * PI], 'Column from -pi to pi': [-PI, PI], 'Column from pi to 3pi': [PI, 3 * PI], 'Column from 1 on, all the way round': [1, 1 + 2 * PI],
  'Column from 2pi back to 0': [2 * PI, 0, false], 'Column from 0 to 2pi, by points too': [0, 2 * PI, true, 'both'], 'Column from a point to itself': [0, 2 * PI, true, 'points'],
};
/** What a round window of radius a takes out of a round wall between the radii R and r. */
function roundWindow(R, r, a) {
  let v = 0;
  for (let i = 0; i < 1e4; i++) { const y = a * Math.cos((PI * (i + 0.5)) / 1e4), s = Math.sqrt(a * a - y * y); v += 2 * s * (Math.sqrt(R * R - y * y) - Math.sqrt(r * r - y * y)) * s * (PI / 1e4); }
  return v;
}
/** The file with ROUND's shapes, 6 m apart; openings: OPENINGS' too; sections: SECTIONS' too, and a beam with a hole; shared: slabs of 30 x 4 x 0.3 m that have one shape, each with so many round openings of its own (0.2 m; [0, 3, 14]), in that order, 0.5 m over each other; whole: columns whose outline is one arc all the way round (WHOLE);
 * several: elements with several bodies, some of which can't be made, and some of which nothing is missing;
 * far: 500 km east and 5000 km north of the origin; spares: blocks of 1 x 1 x 1 m with a clearance (1.5 x 1.5 x 1 m) or a spare body beside their body; uncut: such blocks with openings and cuts, some of which can't be made;
 * lost: a beam with nothing but its axis, a slab whose outline holds nothing, a column its opening takes all of, a note drawn with lines, a room, a site with its border as a line, and a roof with an axis that is made of one part; degrees: angles in degrees; bars: so many bars more, each with a shape of its own (for the times in the README). */
export function sampleRoundIfc({ schema = 'IFC4', unit = 'mm', bars = 0, openings = false, sections = false, shared = [], whole = false, lost = false, several = false, spares = false, uncut = false, far = false, degrees = false } = {}) {
  const old = schema === 'IFC2X3', per = { mm: 1000, m: 1, ft: 1 / 0.3048 }[unit];
  const L = [], add = (text) => `#${L.push(`#${L.length + 1}=${text};`)}`;
  const f = (v) => { const s = String(+(v).toPrecision(15)); return /e/.test(s) ? v.toFixed(12) : /\./.test(s) ? s : `${s}.`; };
  const u = (v) => f(v * per), list = (...a) => `(${a.join(',')})`;
  let made = 0;
  const g = () => `'0PBR${String(++made).padStart(18, '0')}'`;
  const pt = (...p) => add(`IFCCARTESIANPOINT(${list(...p.map(u))})`), dir = (...d) => add(`IFCDIRECTION(${list(...d.map(f))})`);
  const person = add("IFCPERSON($,'Tester',$,$,$,$,$,$)"), org = add("IFCORGANIZATION($,'PB',$,$,$)");
  const both = add(`IFCPERSONANDORGANIZATION(${person},${org},$)`), app = add(`IFCAPPLICATION(${org},'1.0','PB Viewer tests','PBT')`);
  const own = add(`IFCOWNERHISTORY(${both},${app},$,.ADDED.,$,$,$,0)`);
  const metre = add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
  const foot = () => add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0)')},.LENGTHUNIT.,'FOOT',${add(`IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.3048),${metre})`)})`);
  const radian = add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)');
  const angle = () => (!degrees ? radian : add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(0,0,0,0,0,0,0)')},.PLANEANGLEUNIT.,'DEGREE',${add(`IFCMEASUREWITHUNIT(IFCPLANEANGLEMEASURE(0.0174532925199433),${radian})`)})`));
  const turn = (a) => f(degrees ? (a * 180) / PI : a);
  const length = unit === 'm' ? metre : unit === 'mm' ? add('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)') : foot();
  const units = add(`IFCUNITASSIGNMENT(${list(length, add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)'), add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)'), angle())})`);
  const O = pt(0, 0, 0), Z = dir(0, 0, 1), X = dir(1, 0, 0), Y = dir(0, 1, 0), world = add(`IFCAXIS2PLACEMENT3D(${O},${Z},${X})`);
  const context = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${world},$)`);
  const project = add(`IFCPROJECT(${g()},${own},'Round',$,$,$,$,(${context}),${units})`), ground = add(`IFCLOCALPLACEMENT($,${far ? add(`IFCAXIS2PLACEMENT3D(${pt(5e5, 5e6, 0)},${Z},${X})`) : world})`);
  const site = add(`IFCSITE(${g()},${own},'Site',$,$,${ground},${lost ? add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${context},'FootPrint','Curve2D',(${add(`IFCPOLYLINE((${add('IFCCARTESIANPOINT((0.,0.))')},${add('IFCCARTESIANPOINT((9.,0.))')}))`)}))`)}))`) : '$'},$,.ELEMENT.,$,$,$,$,$)`);
  const building = add(`IFCBUILDING(${g()},${own},'Building',$,$,${ground},$,$,.ELEMENT.,$,$,$)`);
  const storey = add(`IFCBUILDINGSTOREY(${g()},${own},'Level 1',$,$,${ground},$,$,.ELEMENT.,0.)`);
  for (const [a, b] of [[project, site], [site, building], [building, storey]]) add(`IFCRELAGGREGATES(${g()},${own},$,$,${a},(${b}))`);
  const at3 = (x, y, z, axis = Z, ref = X) => add(`IFCAXIS2PLACEMENT3D(${pt(x, y, z)},${axis},${ref})`), at2 = (x, y) => add(`IFCAXIS2PLACEMENT2D(${pt(x, y)},$)`);
  const middle = at2(0, 0);
  const circle = (r) => add(`IFCCIRCLEPROFILEDEF(.AREA.,$,${middle},${u(r)})`);
  const rect = (x, y, dx, dy) => add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${at2(x, y)},${u(dx)},${u(dy)})`);
  const up = (profile, h, from = 0) => add(`IFCEXTRUDEDAREASOLID(${profile},${from ? at3(0, 0, from) : world},${Z},${u(h)})`);
  const shape = (kind, ...items) => add(`IFCSHAPEREPRESENTATION(${context},'Body','${kind}',${list(...items)})`);
  const all = [];
  let place = 0;
  const element = (name, rep, cls = 'IFCCOLUMN') => {
    const where = add(`IFCLOCALPLACEMENT(${ground},${at3(6 * place++, 0, 0)})`), body = add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep}))`);
    const e = add(`${cls}(${g()},${own},'${name}',$,'${name}',${where},${body},$${cls === 'IFCBUILDINGELEMENTPROXY' ? ',$' : old && cls !== 'IFCSLAB' ? '' : cls === 'IFCSLAB' ? ',.FLOOR.' : ',$'})`);
    all.push(e);
    return [e, where];
  };
  const opening = ([e, where], solid) => {
    const o = add(`IFCOPENINGELEMENT(${g()},${own},'Opening',$,$,${add(`IFCLOCALPLACEMENT(${where},${world})`)},${add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${shape('SweptSolid', solid)}))`)},$${old ? '' : ',.OPENING.'})`);
    add(`IFCRELVOIDSELEMENT(${g()},${own},$,$,${e},${o})`);
  };
  const line = (...points) => add(`IFCPOLYLINE(${list(...points.map((p) => pt(...p)))})`);
  // an arc about (0, 0), from angle a to angle b, anticlockwise or back
  const arc = (r, a, b) => { const lo = Math.min(a, b), hi = Math.max(a, b); return [add(`IFCTRIMMEDCURVE(${add(`IFCCIRCLE(${middle},${u(r)})`)},(IFCPARAMETERVALUE(${turn(lo)})),(IFCPARAMETERVALUE(${turn(hi)})),.T.,.PARAMETER.)`), b > a]; };
  const at = (r, a) => [r * Math.cos(a), r * Math.sin(a)];
  const sector = (r, t, angle) => {
    const [a, b] = [r - t / 2, r + t / 2], parts = [arc(b, 0, angle), [line(at(b, angle), at(a, angle)), true], arc(a, angle, 0), [line(at(a, 0), at(b, 0)), true]];
    return add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${add(`IFCCOMPOSITECURVE(${list(...parts.map(([c, same]) => add(`IFCCOMPOSITECURVESEGMENT(.CONTINUOUS.,${same ? '.T.' : '.F.'},${c})`)))},.F.)`)})`);
  };

  const [column] = element('Round column', shape('SweptSolid', up(circle(0.5), 4)));
  add(`IFCRELASSOCIATESMATERIAL(${g()},${own},$,$,(${column}),${add(`IFCMATERIAL('Concrete C30/37'${old ? '' : ',$,$'})`)})`);
  element('Pipe', shape('SweptSolid', up(add(`IFCCIRCLEHOLLOWPROFILEDEF(.AREA.,$,${middle},${u(0.5)},${u(0.1)})`), 4)));
  element('Bar, a swept disk', shape('AdvancedSweptSolid', add(`IFCSWEPTDISKSOLID(${line([0, 0, 0], [0, 0, 10])},${u(0.5)},$,${f(0)},${f(1)})`)));
  element('Cylinder, CSG', shape('CSG', add(`IFCCSGSOLID(${add(`IFCRIGHTCIRCULARCYLINDER(${world},${u(4)},${u(0.5)})`)})`)));
  element('Thin bar', shape('SweptSolid', up(circle(0.008), 6)));
  const map = add(`IFCREPRESENTATIONMAP(${world},${shape('SweptSolid', up(circle(0.3), 3))})`);
  const again = (scale) => shape('MappedRepresentation', add(`IFCMAPPEDITEM(${map},${add(`IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,${O},${f(scale)},$)`)})`));
  element('Column used again 1', again(1));
  element('Column used again 2', again(1));
  element('Column used again, scaled', again(2));
  element('Curved wall', shape('SweptSolid', up(sector(20, 0.3, PI / 2), 3)), 'IFCWALL');
  element('Curved deck', shape('SweptSolid', up(sector(300, 12, 0.2), 1)), 'IFCSLAB');
  opening(element('Slab with a round hole', shape('SweptSolid', up(rect(0, 0, 4, 4), 0.3)), 'IFCSLAB'), up(circle(0.5), 1, -0.2));
  const ring = add(`IFCCIRCLE(${middle},${u(0.5)})`), square = line([-2, -2], [2, -2], [2, 2], [-2, 2], [-2, -2]);
  element('Slab with a round void', shape('SweptSolid', up(add(`IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,$,${square},(${ring}))`), 0.3)), 'IFCSLAB');
  opening(element('Pile cut by an opening', shape('SweptSolid', up(circle(0.5), 10))), up(rect(0, 0, 3, 3), 3, 8));
  opening(element('Pile notched by an opening', shape('SweptSolid', up(circle(0.5), 10))), up(rect(1, 0, 2, 3), 3, 8));
  const slant = add(`IFCHALFSPACESOLID(${add(`IFCPLANE(${at3(0, 0, 3, dir(Math.SQRT1_2, 0, Math.SQRT1_2), dir(Math.SQRT1_2, 0, -Math.SQRT1_2))})`)},.F.)`);
  element('Column cut by a slant', shape('Clipping', add(`IFCBOOLEANCLIPPINGRESULT(.DIFFERENCE.,${up(circle(0.5), 4)},${slant})`)));
  element('Revolved', shape('SweptSolid', add(`IFCREVOLVEDAREASOLID(${rect(0.25, 1, 0.5, 2)},${world},${add(`IFCAXIS1PLACEMENT(${O},${Y})`)},${f(2 * PI)})`)));
  const halves = old ? add(`IFCCOMPOSITECURVE(${list(...[[0, PI], [PI, 2 * PI]].map(([a, b]) => add(`IFCCOMPOSITECURVESEGMENT(.CONTINUOUS.,.T.,${arc(0.035, a, b)[0]})`)))},.F.)`)
    : add(`IFCINDEXEDPOLYCURVE(${add(`IFCCARTESIANPOINTLIST2D(${list(...[0, 1, 2, 3].map((i) => list(...at(0.035, (i * PI) / 2).map(u))))})`)},(IFCARCINDEX((1,2,3)),IFCARCINDEX((3,4,1))),.F.)`);
  element('Column of two half circles', shape('SweptSolid', up(add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${halves})`), 1.2)));
  element('Column of an ellipse', shape('SweptSolid', up(add(`IFCELLIPSEPROFILEDEF(.AREA.,$,${middle},${u(0.5)},${u(0.25)})`), 4)));
  if (openings) {
    const deck = element('Deck with 40 round holes', shape('SweptSolid', up(rect(0, 0, 20, 10), 0.3)), 'IFCSLAB');
    for (let i = 0; i < 40; i++) opening(deck, add(`IFCEXTRUDEDAREASOLID(${circle(0.2)},${at3((i % 10) * 2 - 9, Math.floor(i / 10) * 2 - 3, -0.2)},${Z},${u(1)})`));
    const outline = add(`IFCCOMPOSITECURVE((${add(`IFCCOMPOSITECURVESEGMENT(.CONTINUOUS.,.T.,${arc(6, -PI, PI)[0]})`)}),.F.)`);
    const disc = element('Round slab with 14 round holes', shape('SweptSolid', up(add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${outline})`), 0.3)), 'IFCSLAB');
    for (let i = 0; i < 14; i++) opening(disc, add(`IFCEXTRUDEDAREASOLID(${circle(0.2)},${at3((i % 7) - 3, i < 7 ? 1 : -1, -0.2)},${Z},${u(1)})`));
    const tower = element('Tower with 14 round windows', shape('SweptSolid', up(add(`IFCCIRCLEHOLLOWPROFILEDEF(.AREA.,$,${middle},${u(5)},${u(0.4)})`), 20)), 'IFCWALL');
    for (let i = 0; i < 14; i++) {
      const a = (i * 2 * PI) / 7 + 0.1, z = i < 7 ? 3 : 12;
      opening(tower, add(`IFCEXTRUDEDAREASOLID(${circle(0.5)},${at3(4 * Math.cos(a), 4 * Math.sin(a), z, dir(Math.cos(a), Math.sin(a), 0), Z)},${Z},${u(2)})`));
    }
    const straight = element('Wall with 14 windows', shape('SweptSolid', up(rect(0, 0.1, 30, 0.2), 3)), 'IFCWALL');
    for (let i = 0; i < 14; i++) opening(straight, up(rect(2 * i - 13, 0.1, 1, 1), 1, 1));
    const [layer, where] = element('Layer of a wall with 14 round openings', shape('SweptSolid', up(rect(0, 0.1, 30, 0.2), 3)), 'IFCBUILDINGELEMENTPROXY');
    const wall = add(`IFCWALL(${g()},${own},'The whole wall',$,$,${where},$,$${old ? '' : ',$'})`);
    add(`IFCRELAGGREGATES(${g()},${own},$,$,${wall},(${layer}))`);
    all[all.indexOf(layer)] = wall;
    for (let i = 0; i < 14; i++) opening([wall, where], add(`IFCEXTRUDEDAREASOLID(${circle(0.5)},${at3(2 * i - 13, -0.5, 1.5, Y, X)},${Z},${u(1)})`));
  }
  if (shared.length) {
    const plank = add(`IFCREPRESENTATIONMAP(${world},${shape('SweptSolid', up(rect(0, 0, 30, 4), 0.3))})`), move = add(`IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,${O},1.,$)`);
    shared.forEach((n, k) => {
      const e = element(`Plank ${k + 1} with ${n}`, shape('MappedRepresentation', add(`IFCMAPPEDITEM(${plank},${move})`)), 'IFCSLAB');
      for (let i = 0; i < n; i++) opening(e, add(`IFCEXTRUDEDAREASOLID(${circle(0.2)},${at3((i % 25) - 12, i < 25 ? 1 : -1, -0.2)},${Z},${u(1)})`));
    });
  }
  if (whole) for (const [name, [a, b, same = true, by]] of Object.entries(WHOLE)) {
    const ends = [a, b].map((t) => list(...(by ? [pt(...at(0.5, t))] : []), ...(by === 'points' ? [] : [`IFCPARAMETERVALUE(${turn(t)})`])));
    const c = add(`IFCTRIMMEDCURVE(${add(`IFCCIRCLE(${middle},${u(0.5)})`)},${ends},.${same ? 'T' : 'F'}.,.PARAMETER.)`);
    element(name, shape('SweptSolid', up(add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${add(`IFCCOMPOSITECURVE((${add(`IFCCOMPOSITECURVESEGMENT(.CONTINUOUS.,.T.,${c})`)}),.F.)`)})`), 4)));
  }
  if (lost) {
    element('Beam with an axis only', add(`IFCSHAPEREPRESENTATION(${context},'Axis','Curve3D',(${line([0, 0, 0], [5, 0, 0])}))`), 'IFCBEAM');
    element('Slab of nothing', shape('SweptSolid', up(add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${line([0, 0], [0, 0])})`), 0.3)), 'IFCSLAB');
    opening(element('Column cut away', shape('SweptSolid', up(rect(0, 0, 0.4, 0.4), 3))), add(`IFCEXTRUDEDAREASOLID(${rect(0, 0, 1, 1)},${at3(0, 0, -1)},${Z},${u(5)})`));
    const drawn = add(`IFCSHAPEREPRESENTATION(${context},'Annotation','GeometricCurveSet',(${add(`IFCGEOMETRICCURVESET((${line([0, 0, 0], [1, 0, 0])}))`)}))`);
    all.push(add(`IFCANNOTATION(${g()},${own},'A note of lines',$,$,${ground},${add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${drawn}))`)})`));
    const room = add(`IFCSPACE(${g()},${own},'Room',$,$,${ground},${add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${shape('SweptSolid', up(rect(0, 0, 4, 4), 3))}))`)},$,.ELEMENT.,.INTERNAL.,$)`);
    add(`IFCRELAGGREGATES(${g()},${own},$,$,${storey},(${room}))`);
    const [cover] = element('Cover of the roof', shape('SweptSolid', up(rect(0, 0, 5, 5), 0.2)), 'IFCSLAB'), axis = add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${context},'Axis','Curve3D',(${line([0, 0, 0], [5, 0, 0])}))`)}))`), roof = add(`IFCROOF(${g()},${own},'Roof',$,$,${ground},${axis},$,${old ? '.NOTDEFINED.' : '$'})`);
    add(`IFCRELAGGREGATES(${g()},${own},$,$,${roof},(${cover}))`);
    all[all.indexOf(cover)] = roof;
  }
  if (several) {
    const nothing = up(add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${line([0, 0], [0, 0])})`), 1), plate = (x = 0, h = 1) => up(rect(x, 0, 0.3, 0.3), h);
    const angle = add(`IFCLSHAPEPROFILEDEF(.AREA.,$,${middle},${u(0.2)},${u(0.1)},${u(0.01)},$,$,$${old ? ',$,$' : ''})`);
    const mirrored = old ? add(`IFCDERIVEDPROFILEDEF(.AREA.,$,${angle},${add(`IFCCARTESIANTRANSFORMATIONOPERATOR2D(${dir(-1, 0)},${dir(0, 1)},${add(`IFCCARTESIANPOINT((0.,0.))`)},1.)`)},$)`) : add(`IFCMIRROREDPROFILEDEF(.AREA.,$,${angle},*,$)`);
    const mapped = (...items) => add(`IFCMAPPEDITEM(${add(`IFCREPRESENTATIONMAP(${world},${shape('SolidModel', ...items)})`)},${add(`IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,${O},1.,$)`)})`);
    const both = (a, op, b) => add(`IFCBOOLEANRESULT(.${op}.,${a},${b})`), hole = (e, x = 0, dx = 0.1) => opening(e, up(rect(x, 0, dx, dx), 3, -1));
    element('Plate and L', shape('SweptSolid', plate(), up(angle, 1)), 'IFCBEAM');
    element('Plate and mirrored L', shape('SweptSolid', plate(), up(mirrored, 1)), 'IFCBEAM');
    element('L only', shape('SweptSolid', up(angle, 1)), 'IFCBEAM');
    element('Two sections in one, one mirrored', shape('SweptSolid', up(add(`IFCCOMPOSITEPROFILEDEF(.AREA.,$,(${rect(0, 0, 0.3, 0.3)},${mirrored}),$)`), 1)), 'IFCBEAM');
    element('Mirrored L only', shape('SweptSolid', up(mirrored, 1)), 'IFCBEAM');
    element('Plate and nothing', shape('SweptSolid', plate(), nothing), 'IFCBEAM');
    element('Plate and nothing, mapped', shape('MappedRepresentation', mapped(plate(), nothing)), 'IFCBEAM');
    element('Plate and nothing in a map of its own', shape('MappedRepresentation', mapped(plate()), mapped(nothing)), 'IFCBEAM');
    hole(element('Plate and nothing, with a hole', shape('SweptSolid', plate(), nothing), 'IFCBEAM'));
    element('Plate joined with nothing', shape('CSG', both(plate(), 'UNION', nothing)), 'IFCBEAM');
    element('Nothing joined with a plate', shape('CSG', both(nothing, 'UNION', plate())), 'IFCBEAM');
    element('Nothing in a joined body', shape('CSG', both(both(plate(), 'UNION', nothing), 'DIFFERENCE', up(rect(1, 0, 0.1, 0.1), 1))), 'IFCBEAM');
    element('Plate less nothing', shape('CSG', both(plate(), 'DIFFERENCE', nothing)), 'IFCBEAM');
    // nothing is missing of these
    element('Plate with its axis', `${add(`IFCSHAPEREPRESENTATION(${context},'Axis','Curve3D',(${line([0, 0, 0], [0, 0, 1])}))`)},${shape('SweptSolid', plate())}`, 'IFCBEAM');
    element('Plate with its footprint', `${add(`IFCSHAPEREPRESENTATION(${context},'FootPrint','GeometricCurveSet',(${add(`IFCGEOMETRICCURVESET((${line([0, 0, 0], [1, 0, 0])}))`)}))`)},${shape('SweptSolid', plate())}`, 'IFCBEAM');
    element('Plate with a line in its body', shape('SolidModel', plate(), line([0, 0, 0], [0, 0, 2])), 'IFCBEAM');
    hole(element('Two plates, one cut away', shape('SweptSolid', plate(), plate(1)), 'IFCBEAM'), 1, 0.5);
    element('Two plates, one clipped away', shape('Clipping', plate(), both(plate(1), 'DIFFERENCE', up(rect(1, 0, 1, 1), 3, -1))), 'IFCBEAM');
    // the same of shells and loose faces: a box as six faces, or six of which nothing can be made
    const faces = (x, size = 0.3) => { const p = [0, 1].flatMap((z) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => pt(x + (i * size) / 2, (j * size) / 2, size && z))); return list(...['0321', '4567', '0154', '1265', '2376', '3047'].map((f) => add(`IFCFACE((${add(`IFCFACEOUTERBOUND(${add(`IFCPOLYLOOP(${list(...[...f].map((i) => p[i]))})`)},.T.)`)}))`))); };
    const shells = (...boxes) => add(`IFCSHELLBASEDSURFACEMODEL(${list(...boxes.map((b) => add(`IFCCLOSEDSHELL(${faces(...b)})`)))})`), loose = (...boxes) => add(`IFCFACEBASEDSURFACEMODEL(${list(...boxes.map((b) => add(`IFCCONNECTEDFACESET(${faces(...b)})`)))})`);
    for (const [name, of] of [['shells', shells], ['faces', loose]]) {
      hole(element(`Two boxes of ${name}, one cut away`, shape('SurfaceModel', of([0]), of([1])), 'IFCBEAM'), 1, 0.5);
      hole(element(`Two boxes of ${name} in one, one cut away`, shape('SurfaceModel', of([0], [1])), 'IFCBEAM'), 1, 0.5);
      element(`Box and nothing, of ${name}`, shape('SurfaceModel', of([0]), of([1, 0])), 'IFCBEAM');
    }
    element('A plate twice', shape('SweptSolid', plate(), plate(0.5), plate(1)), 'IFCBEAM');
  }
  const block = (x = 0, h = 1) => up(rect(x, 0, 1, 1), h), nil = () => up(add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${line([0, 0], [0, 0])})`), 1);
  if (spares) {
    const named = (id, ...items) => add(`IFCSHAPEREPRESENTATION(${context},${id ? `'${id}'` : '$'},'SweptSolid',${list(...items)})`);
    const its = { body: () => named('Body', block()), free: () => named('Clearance', up(rect(0, 0, 1.5, 1.5), 1)), spare: () => named('Body-FallBack', block()), none: () => named('Body', nil()), never: () => named('Body', add(`IFCBOOLEANRESULT(.INTERSECTION.,${nil()},${block()})`)), other: () => named('Facetation', block()), unnamed: () => named(null, block()),
      axis: () => add(`IFCSHAPEREPRESENTATION(${context},'Axis','Curve3D',(${line([0, 0, 0], [0, 0, 1])}))`) };
    // a box of 1 x 1 x h m from z = 0, all its sides or some
    const brep = (h, sides) => { const p = [0, h].flatMap((z) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => pt(i / 2, j / 2, z))); return add(`IFCFACETEDBREP(${add(`IFCCLOSEDSHELL(${list(...sides.map((f) => add(`IFCFACE((${add(`IFCFACEOUTERBOUND(${add(`IFCPOLYLOOP(${list(...[...f].map((i) => p[i]))})`)},.T.)`)}))`)))})`)})`); };
    Object.assign(its, { open: () => named('Body', brep(1, ['0321', '4567', '0154'])), flat: () => named('Body', up(rect(0, 0, 1, 1), 0)), empty: () => named('Body'), sheet: () => named('Body-FallBack', brep(1, ['0321'])) });
    const has = (name, ...reps) => element(name, reps.map((r) => its[r]()).join(','), 'IFCBEAM');
    has('Block', 'body');
    has('Block with a clearance', 'body', 'free');
    has('Block after its clearance', 'free', 'body');
    has('Block with a spare body', 'body', 'spare');
    has('Block with both', 'axis', 'spare', 'free', 'body');
    has('Spare body only', 'spare');
    has('Spare body and an axis', 'axis', 'spare');
    has('Spare body and a clearance', 'free', 'spare');
    has('Block by another name', 'other');
    has('Block by another name, with a clearance', 'other', 'free');
    has('Block without a name', 'unnamed');
    has('Clearance only', 'free');
    has('Nothing, and a spare body', 'none', 'spare', 'free');
    has('Nothing at all, and a spare body', 'never', 'spare');
    has('Three sides of a block, and a spare body', 'open', 'spare');
    has('Flat, and a spare body', 'spare', 'flat');
    has('Block with a spare body of one side', 'sheet', 'body');
    has('No body in it, and a clearance', 'empty', 'free');
    has('Nothing, and a clearance', 'none', 'free');
    // two elements with one shape between them
    const [, first] = has('Nothing, and a spare body, 1 of 2', 'none', 'spare'), same = L.findLast((l) => /=IFCPRODUCTDEFINITIONSHAPE/.test(l)).split('=')[0];
    all.push(add(`IFCBEAM(${g()},${own},'Nothing, and a spare body, 2 of 2',$,$,${add(`IFCLOCALPLACEMENT(${first},${at3(0, 3, 0)})`)},${same},$${old ? '' : ',$'})`));
    opening(has('Block with a clearance and a hole', 'body', 'free'), up(rect(0, 0, 0.5, 0.5), 3, -1));
    // (its spare body is wider than the opening, its body is not)
    opening(element('Block taken away', `${its.body()},${named('Body-FallBack', up(rect(0, 0, 3, 1), 1))}`, 'IFCBEAM'), up(rect(0, 0, 2, 2), 3, -1));
    // openings with more than one representation, as elements have
    const holed = (e, ...reps) => add(`IFCRELVOIDSELEMENT(${g()},${own},$,$,${e[0]},${add(`IFCOPENINGELEMENT(${g()},${own},'Opening',$,$,${add(`IFCLOCALPLACEMENT(${e[1]},${world})`)},${add(`IFCPRODUCTDEFINITIONSHAPE($,$,${list(...reps)})`)},$${old ? '' : ',.OPENING.'})`)})`);
    const window = (x = 0) => up(rect(x, 0, 0.5, 0.5), 3, -1);
    holed(has('Opening of nothing, and a spare body', 'body'), its.none(), named('Body-FallBack', window()));
    holed(has('Opening with a spare body', 'body'), named('Body', window()), named('Body-FallBack', up(rect(0, 0, 0.6, 0.6), 3, -1)));
    holed(has('Opening with a clearance', 'body'), named('Body', window()), its.free());
    const many = element('Slab of 14 round holes with a clearance', `${named('Body', up(rect(0, 0, 20, 2), 0.3))},${named('Clearance', up(rect(0, 0, 21, 3), 1))}`, 'IFCSLAB');
    for (let i = 0; i < 14; i++) opening(many, add(`IFCEXTRUDEDAREASOLID(${circle(0.2)},${at3(i - 7, 0, -0.2)},${Z},${u(2)})`));
    holed(many, its.none(), named('Body-FallBack', window(9)));
  }
  if (uncut) {
    const both = (a, op, b) => add(`IFCBOOLEANRESULT(.${op}.,${a},${b})`), less = (a, b) => both(a, 'DIFFERENCE', b), hole = (x = 0.25) => up(rect(x, 0, 0.25, 0.5), 3, -1), body = (item, kind = 'CSG') => shape(kind, item);
    // a half space below z, whole or within an outline
    const below = (z) => add(`IFCHALFSPACESOLID(${add(`IFCPLANE(${at3(0, 0, z)})`)},.T.)`), within = (z, ...points) => add(`IFCPOLYGONALBOUNDEDHALFSPACE(${add(`IFCPLANE(${at3(0, 0, z)})`)},.T.,${world},${line(...points)})`);
    const flat = (...points) => up(add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${line(...points)})`), 3, -1);
    const has = (name, item, ...holes) => { const e = element(name, body(item), 'IFCBEAM'); for (const h of holes) opening(e, h); return e; };
    has('Opening of nothing', block(), nil());
    has('One opening, one of nothing', block(), hole(), nil());
    has('Opening of a hole and nothing', block(), `${hole()},${nil()}`);
    has('Opening of a hole joined with nothing', block(), both(hole(), 'UNION', nil()));
    has('Opening whose points are in a line', block(), flat([0, 0], [0.2, 0], [0.4, 0], [0, 0]));
    has('Opening without depth', block(), up(rect(0, 0, 0.5, 0.5), 0, -1));
    has('Opening without width', block(), up(rect(0, 0, 0, 0.5), 3, -1));
    has('Less nothing', less(block(), nil()));
    has('Less a hole and nothing', less(less(block(), hole()), nil()));
    has('Less nothing and a hole', less(less(block(), nil()), hole()));
    has('Less nothing, joined', both(less(block(), nil()), 'UNION', block(0.5)));
    has('Clipped by a half space of nothing', add(`IFCBOOLEANCLIPPINGRESULT(.DIFFERENCE.,${block()},${within(0.5, [0, 0], [0, 0], [0, 0], [0, 0])})`));
    element('Less nothing, mapped', shape('MappedRepresentation', add(`IFCMAPPEDITEM(${add(`IFCREPRESENTATIONMAP(${world},${body(less(block(), nil()))})`)},${add(`IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,${O},1.,$)`)})`)), 'IFCBEAM');
    const [layer, where] = element('Layer of a wall with an opening of nothing', body(block()), 'IFCBUILDINGELEMENTPROXY'), wall = add(`IFCWALL(${g()},${own},'Wall of one layer',$,$,${where},$,$${old ? '' : ',$'})`);
    add(`IFCRELAGGREGATES(${g()},${own},$,$,${wall},(${layer}))`);
    all[all.indexOf(layer)] = wall;
    opening([wall, where], nil());
    const many = has('Slab of 14 round holes and one of nothing', up(rect(0, 0, 20, 2), 0.3), nil());
    for (let i = 0; i < 14; i++) opening(many, add(`IFCEXTRUDEDAREASOLID(${circle(0.2)},${at3(i - 7, 0, -0.2)},${Z},${u(2)})`));
    // of faces: a box, or nothing, each as one body or as six
    const faces = (x, size) => { const p = [-0.5, 1.5].flatMap((z) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => pt(x + (i * size) / 2, (j * size) / 2, size ? z : 0))); return ['0321', '4567', '0154', '1265', '2376', '3047'].map((f) => add(`IFCFACE((${add(`IFCFACEOUTERBOUND(${add(`IFCPOLYLOOP(${list(...[...f].map((i) => p[i]))})`)},.T.)`)}))`)); };
    const shell = (...a) => add(`IFCSHELLBASEDSURFACEMODEL((${add(`IFCCLOSEDSHELL(${list(...faces(...a))})`)}))`), sets = (...a) => add(`IFCFACEBASEDSURFACEMODEL(${list(...faces(...a).map((f) => add(`IFCCONNECTEDFACESET((${f}))`)))})`), brep = (...a) => add(`IFCFACETEDBREP(${add(`IFCCLOSEDSHELL(${list(...faces(...a))})`)})`);
    for (const [name, of] of [['a shell', shell], ['six face sets', sets], ['a brep', brep]]) { has(`Opening of ${name}`, block(), of(0, 0.5)); has(`Opening of ${name} with nothing in it`, block(), of(0, 0)); }
    // too much taken off, not too little
    has('Opening that is a hole less nothing', block(), less(hole(), nil()));
    has('Less a hole that is less nothing', less(block(), less(hole(), nil())));
    // all of these could be made
    has('Opening beside it', block(), up(rect(3, 0, 1, 1), 1));
    has('Less a block beside it', less(block(), block(3)));
    has('Clipped beside it', add(`IFCBOOLEANCLIPPINGRESULT(.DIFFERENCE.,${block()},${below(-1)})`));
    has('Clipped', add(`IFCBOOLEANCLIPPINGRESULT(.DIFFERENCE.,${block()},${below(0.5)})`));
    has('Clipped in one half', add(`IFCBOOLEANCLIPPINGRESULT(.DIFFERENCE.,${block()},${within(0.5, [0, -1], [1, -1], [1, 1], [0, 1], [0, -1])})`));
    // a box of a millimetre, drawn 500 times as large
    const tiny = add(`IFCREPRESENTATIONMAP(${world},${body(up(rect(0, 0, 0.001, 0.001), 0.001))})`), scaled = add(`IFCMAPPEDITEM(${tiny},${add(`IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,${O},500.,$)`)})`);
    has('Opening scaled up', block(), scaled);
    has('All of it taken away', block(), up(rect(0, 0, 2, 2), 3, -1));
    has('Two openings, one twice', block(), hole(), hole(), hole(-0.25));
  }
  if (sections) {
    const mm = (v) => (v == null ? '$' : typeof v === 'string' ? turn(Math.atan(parseFloat(v) / 100)) : u(v / 1000));
    const profile = ([kind, ...sizes], [x, y, dx, dy] = [0, 0, 1, 0]) => {   // (IFC2X3: no edge radius or slope of an I, the middle of gravity of an L, a U, a T and a C)
      const more = !old ? [] : { LShape: ['$', '$'], UShape: ['$'], TShape: ['$'], CShape: ['$'] }[kind] ?? [], its = kind === 'IShape' ? Array.from({ length: old ? 5 : 7 }, (_, i) => sizes[i] ?? null) : sizes;
      return add(`IFC${kind.toUpperCase()}PROFILEDEF(${['.AREA.', `'${kind}'`, add(`IFCAXIS2PLACEMENT2D(${pt(x / 1000, y / 1000)},${dir(dx, dy)})`), ...its.map(mm), ...more].join(',')})`);
    };
    for (const [name, { ifc, at, since }] of Object.entries(SECTIONS)) if (!since || !old) element(name, shape('SweptSolid', up(profile(ifc, at), 6)));
    opening(element('Beam with a hole in its web', shape('SweptSolid', up(profile(SECTIONS['HEA 300'].ifc), 6))), add(`IFCEXTRUDEDAREASOLID(${circle(0.05)},${at3(-1, 0, 3, X, Y)},${Z},${u(2)})`));
    // tapered: from one section to another. The first keeps its fillets; the others have ends whose outlines can't be laid on each other point by point
    if (!old) for (const [name, ...ends] of TAPERED) element(name, shape('AdvancedSweptSolid', add(`IFCEXTRUDEDAREASOLIDTAPERED(${profile(ends[0])},${world},${Z},${u(1)},${profile(ends[1])})`)));
    const [flanged] = element('I with two flanges', shape('SweptSolid', up(add(`IFCASYMMETRICISHAPEPROFILEDEF(.AREA.,$,${middle},${[300, 400, 12, 20, 18, 200, 15, 12, ...(old ? [null] : [null, null, null, null])].map(mm).join(',')})`), 6)));
    add(`IFCRELASSOCIATESMATERIAL(${g()},${own},$,$,${list(...all.slice(all.indexOf(flanged) - Object.keys(SECTIONS).length - (old ? 0 : TAPERED.length)))},${add(`IFCMATERIAL('Steel S355'${old ? '' : ',$,$'})`)})`);
  }
  for (let i = 0; i < bars; i++) element(`Bar ${i + 1}`, shape('SweptSolid', up(circle(0.006 + 0.001 * (i % 10)), 3 + (i % 100) / 10)), 'IFCBUILDINGELEMENTPROXY');
  add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${g()},${own},$,$,${list(...all)},${storey})`);
  return [
    'ISO-10303-21;', 'HEADER;', "FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');",
    "FILE_NAME('round.ifc','2026-12-28T12:00:00',(''),(''),'PB Viewer tests','PB Viewer tests','');",
    `FILE_SCHEMA(('${schema}'));`, 'ENDSEC;', 'DATA;', ...L, 'ENDSEC;', 'END-ISO-10303-21;', '',
  ].join('\n');
}
