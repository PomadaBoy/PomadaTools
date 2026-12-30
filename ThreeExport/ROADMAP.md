# PB Viewer: roadmap

## At a glance

As of December 23, 2026. Each line links to the details and the decisions below.

**Next**

- [ ] [Full screen on phones](#full-screen-on-phones): the model alone, with a few small buttons over it
- [ ] [BCF issues](#2-bcf-issues), to and from Revit, Solibri, BIMcollab and others
- [ ] [Selection sets](#7-selection-sets), as in Navisworks: elements kept under a name, to use again
- [ ] [Alignments with stations](#8-alignments-with-stations) from a Civil 3D drawing, used to split
  elements into zones as an IFC 4.3 alignment is today; that one to test on a real alignment
- [ ] [More from an IFC](#9-more-from-an-ifc-wall-layers-openings-surfaces): wall, floor and roof
  layers as elements, sizes of openings, top, bottom and side surfaces
- [ ] [Drawings in 2D](#10-drawings-in-2d-as-in-cad), as in CAD: first the drawing alone, seen flat from
  above, then 2D and 3D together

The order (December 30, 2026): first the open faults that give wrong numbers, then the owner's tests,
then the split of `viewer.js` (issues #12 to #28), then these.

**To test more, on real models**

- [ ] [Clash check](#1-clash-check-built): structure against architecture, one file in itself,
  pipes and ducts, a bridge over terrain and roads; run again on a newer version of a file
- [ ] Areas: openings under a limit not deducted (looked right in a first try): small and large
  openings, doors, openings divided by a line or a wall, the totals in Quantities and Excel
- [ ] Areas: cut by elements: rooms along a long wall, slabs with beams and columns, walls that cross
- [ ] Areas: shapes drawn on a face: walls, slabs, moved and changed later
- [ ] Areas: split at zones: pours of walls, decks and round columns, the m² of each zone in
  Quantities and Excel, zones changed afterwards

**Later, or when needed**

- [ ] Own parameter values written back into the Revit model
- [ ] Compare versions: what is new, gone or changed after a Replace
- [ ] Circles and arcs in the zone sketch
- [ ] A mode bar, and Quantities as a drawer ([UI](#6-ui-optimisation))
- [ ] [Converter .exe](#4-converter-exe-only-if-needed), only if a file is too big for the browser
- [ ] The [smaller things](#smaller-things-noted-on-the-way) noted on the way

**Done**

- [x] IFC files and Revit exports in one scene; Save file; web app with an offline copy
- [x] [Replace a file with a newer version](#done-replace-a-file-with-a-newer-version)
- [x] [Several elements selected](#done-several-selected-with-ctrlclick)
- [x] [Own parameters](#done-own-parameters), with Excel import and export
- [x] [How values are written](#done-how-values-are-written-one-table-for-all): one table for all fields, and for
  all that the viewer shows
- [x] [Zones and Parts](#3-zones-and-parts-like-revit-parts-built), with sketches and splits along an axis
- [x] [DWG and DXF files](#5-dwg-and-dxf-files-from-civil-3d-built), Civil 3D's corridor solids with their
  property sets too
- [x] [Areas](#areas-on-faces-formwork-paint-built): faces, or shapes drawn on them, measured for
  formwork and paint, cut by lines or by the elements against them, split at zones, with a limit for
  small openings
- [x] [Clash check](#1-clash-check-built) between files and inside one file: overlaps, distances,
  free height, with statuses kept from run to run

## The first version

The viewer of Export 3D HTML and PB Viewer are one page (see [README](README.md)). The first
version, December 2026, opens IFC files and our exports together:

- several files in one scene, placed by survey coordinates, moved by hand when needed
- IFC2x3, IFC4 and IFC4.3 in the page itself, offline, with property sets, quantities and
  computed volumes
- the model tree (IFC spatial structure; level and category for exports)
- IFC 4.3 alignment axes with stations
- Save file with everything in it; PB Viewer as a web app with an offline copy
- Replace a file with a newer version (December 9, 2026), and Undo / Put back for Remove
- Several elements selected with Ctrl+click (December 10, 2026)
- A grid button by Fit model, Save on the toolbar, Same file in Hide and Isolate, a long title
  kept inside the header, and the Views and Cuts cards scrolling above the details sheet on
  phones (December 10, 2026)
- Own parameters: made in the viewer, filled in on elements, set on everything a filter
  matches, imported from Excel or CSV, saved in the file (December 10, 2026)
- Settings in the grid button's place by Fit model: the grid, the theme and the units
  (December 14, 2026)

Decided to come after IFC, in this order unless something more urgent turns up:

## Done: replace a file with a newer version

- A Replace button on a file in the files panel: a newer export of the same model takes the
  old one's place, and its saved views, hidden elements, measurements and (later) our own
  parameters carry over to the elements that still exist.
- Saved views name elements by Element keys (see CONTEXT.md) since December 9, 2026, which is
  what makes this possible.
- Built as decided (grilling, December 9, 2026):
  - Any file (.glb, .html, .ifc) may replace any other. When fewer than half of the old
    elements are found in the new one, the viewer asks before replacing. From a saved page
    with several models, it takes the one with the same name, else refuses.
  - The entry keeps its manual move and rotation, its eye and everything shown now; it takes
    the new file's name. Measurements stay where they were.
  - A note afterwards: elements kept, new, no longer there.
  - Undo: the old version is held until the page closes (since December 28, 2026 every one, not only the last), one step back at a time, through
    an Undo link in the note and "Back to the previous version" on the file's row. It works
    like replacing back: what was done since carries over by key. Save file writes only the
    current version.
  - Remove (×) gets an Undo too: an Undo link, and a dimmed "Put back" row per removed file
    until the page closes. The file comes back as it was when removed (place in the list,
    name, move, eye, hidden elements, legend rows, measurements, its isolated elements). Views
    keep its elements while it is out; Save file writes only the files in the scene.
  - IFC alignment axes are remembered by their name (their line number changes in a newer
    IFC), with the line number only when two have the same name.

## Done: several selected with Ctrl+click

- Asked for on December 10, 2026: select several elements on a PC, save a view, and see them
  on a phone (phones select one at a time).
- Built as decided (grilling, December 10, 2026):
  - Ctrl+click adds an element or, when it is selected already, takes it out; Shift+click
    takes one out, as in Revit. A click selects one, a click on nothing clears; Ctrl+click on
    nothing keeps the selection. The same on the filter's list and the model tree's rows.
  - Hide, Isolate and their menus (same type, family, category, level: like any of them), HH
    HI HC IC, Box cut (one box around all of them), F and Esc act on all of them; Add cut uses
    the face clicked last.
  - The inspect panel lists them with their IDs and total volume: a name shows its
    properties, × takes one out, Copy IDs copies them for Revit's Select by ID.
  - A view keeps them all; views saved before, with one, open as they did.

## Done: own parameters

- Parameters added in the viewer (CONTEXT.md, Own parameter): text, a number with an optional
  unit, yes/no, one of a list of values, or a date. Every element of every file has each one,
  empty until a value is set.
- Decided (grilling, December 10, 2026):
  - A name a file already uses is refused, and "Status (own)" is suggested.
  - Made and managed in the details panel: an Own parameters group with **+ Add** and
    **Manage** (rename, unit, list, delete), no new tool button. Every own parameter shows
    there as a field, blank when empty. Fields edit directly (Enter or leaving the field
    saves, Esc cancels), on phones too. With several selected, a field says "varies" when
    they differ; typing sets all of them, × clears all of them.
  - Filter: **Set value…** on the matching elements, with the count on the button.
  - They work like any parameter: Filter (rules and search), Colour by (a list in its own
    order, dates as a range from earliest to latest), Quantities. For dates, Filter's >, ≥, <
    and ≤ mean later and earlier. A value not in a list can be added to it while setting.
  - Rename updates the filter, colours, Quantities and saved views that use the name; delete
    asks first. One Undo history (Ctrl+Z) with Hide and Isolate, and a note with Undo after
    each change.
  - Save file keeps them by Element key; Views do not hold values. A newer Version keeps the
    values of the elements still in it, and the note counts those no longer there.
  - Import from Excel or CSV: rows matched by Element key, UniqueId or GlobalId, or Element ID
    where it is unique in the scene; a preview first; empty cells leave values as they are.
    Quantities' Every element export gets a Unique ID column, so a table can go to Excel and
    back.
- Built in three steps: 1. the module (`viewer/src/ownparams.js`) and its tests; 2. the
  details panel, Filter, Colour by, Quantities, search, Save file and Undo; 3. Set value in
  Filter, import (`viewer/src/ownimport.js`, with its own .xlsx and CSV reader), the Unique ID
  column. Import is also in the Own parameters group (**Import…**), and a spreadsheet dropped
  on the page goes to it.
- Then (asked for on December 10, 2026): each date parameter has a format, a day (2026-12-10,
  10.12.2026, 2026/12/10) or only a month and year (2026-12, 12.2026, 2026/12); typed any of
  these ways or picked with a calendar button; changed in Manage. Date parameters made before
  keep 2026-12-10. Filter, Colour by and Quantities put them in time order.
- Then: Add to Quantities next to Copy, Colour by and Filter on value on every property row (a
  number as a column, the rest to Group by), and all four on an own parameter's name.
- Then: Export to Excel in Manage, the definitions with or without the values, and Import… of
  such a file in another model through a preview (new, there already, skipped, renamed).
- Later: a PBTools button that writes the values back into the Revit model from the Every
  element export; taking values from another copy of the file (two people filling in their
  own copies), with BCF; setting a value on a Quantities row (its group).

## Done: how values are written, one table for all

Asked for on December 23, 2026, after the review of the whole viewer (its finding 42), to do once that
review's repairs are in. In the user's words: "1.500 should be 1.5 kg/m³ and if user wants 1500 kg/m³ he
writes 1500. we should make a table how values are written this is important so it is same format
for all".

**Decided:** a point or a comma is always the decimal sign, in every field: `1.500` and `1,500` are 1.5;
one thousand five hundred is written `1500`.

**Agreed with the user on December 24, 2026** ("yes to the table with all ten suggestions"). Any number, in
every field:

| typed | read as |
|---|---|
| `1500` | 1500 |
| `1.5`, `1,5`, `1.500`, `1,500` | 1.5 |
| `.5`, `-3`, `+3` | 0.5, -3, 3 |
| `1 500`, `1'500` | 1500 where one number fits; refused where several do (distances, stations): "Write 1500, or 1; 500" |
| `1.500,5`, `1,500.5`, `1.234.567` | refused: "Two decimal signs. Write 1500.5" |
| `12 37`, `12abc`, `1e3` | refused where one number fits |

What is refused changes nothing, and a note says how to write it. A field that stays open shows what
was read: `1.500` becomes `1.5`.

Each kind of value (written: always a point, thousands not set apart):

| kind | typed | also refused | written |
|---|---|---|---|
| Length | `2.5` in the unit of Settings, or `2500 mm`, `2.5 m` | `5 kg` | `2.500 m`, `12500 mm`; decimals of Settings |
| Area | `2.5`, `2.5 m²`, `2500 cm2` | below 0 | `1250.00 m²`; decimals of Settings |
| Volume (filter rules, own parameters) | `8.5 m³`, `250 dm³` | another kind of unit, in own parameters | `1250.5 m³`; decimals of Settings, zeros at the end dropped |
| Weight (filter rules, own parameters) | `1500 kg`, `1.5 t` | as volume | `12500 kg`; as volume |
| Density | `2500`, `2500 kg/m³`, `2.5 t/m³` | below 0, above 30000 | `2500 kg/m³`, `1.5 kg/m³`; up to 3 decimals |
| Angle | `12.5`, `12.5°`, `-30` | | `12.5°`; up to 3 decimals (by the pointer: 1) |
| Station | `1+260`, `1+287.5`, `1260`, `1260 m` | `1 500` | `1+260`, `1+287.5`; up to 3 decimals |
| Position | not typed | | `4812345.678`: metres, 3 decimals |
| Number of an own parameter | `12.5`, `12.5 m³`; `1200 mm` in one in m is 1.2 | another kind of unit | `12.5 m³`, as many decimals as it has |
| Date | `2026-12-10`, `10.12.2026`, `2026/12/10`; months `2026-12`, `12.2026`, `2026/12` | `10/12/2026` | in its parameter's format; one without a format `2026-12-10`, with the time `2026-12-10 16:40` |
| Count | not typed | | `1234 elements` |

- **Filter rules:** >, ≥, < and ≤ with a refused number find nothing, and the rule says why. "Equals" still
  finds the very same text, so Filter on value goes on working on a File's own text.
- **Formulas:** a number has no unit there, and `1 500` is refused with a note.
- **Units typed:** every field takes its own unit and the others of the same kind. Without one, stations
  and "every … m" along an alignment are in metres, whatever the length unit is.
- **An Area's numbers** stay `12.50 m²`, and its perimeter `14.200 m`: they are what the colours picked for
  such values are kept by.
- **Files made:** the CSV keeps the decimal sign of the computer's region, or Excel would not open it right. The
  Excel files' cells stay numbers, shown without thousands (`1500.00`).
- **Import:** number cells of an Excel file are not touched. When one cell of a column has two marks
  (`1,234.5`), a `1,500` in that column is refused too; a column with only such ones says "1,500 is read as 1.5".
- **A File's own text** (Revit, IFC, a drawing) is another thing: shown as the File writes it and read as
  before, with the exact number beside it where there is one.
- **On the page:** a part of Settings that opens, "How to write numbers".

Built on December 24, 2026: one reader and one writer in `viewer/src/units.js` (`typed`, `written`), used by every
field, the filter's rules, formulas, stations, the import, and all that is shown. Colours picked for a range were
kept by names such as "1,500 – 2,000 kg": they are found again under the new ones. The rest with
[issue 7](https://github.com/PomadaBoy/PomadaTools/issues/7): the colour legend in the units and decimals of Settings, what is
picked in it kept by names Settings do not change; the zones' totals in units Settings do not have (kN, lb, ft³) in
those, never turned into kg or m³; one unit written two ways (m³, m3) one in Quantities. Decided with it: mm beside m in
one column of Quantities stays not added up. Decided with [issue 43](https://github.com/PomadaBoy/PomadaTools/issues/43): the
Volume (m³) column of Quantities has three decimals at most, as Settings start with; Excel and the CSV keep the digits.

## 1. Clash check: built

- Between two files (structure against architecture, a bridge against the terrain or a road),
  and inside one file.
- Decided (December 22, 2026): each side is a file and its categories, or what is selected, or
  what the filter shows, and a check keeps its name and is run again on a newer version; a clash
  clicked shows its two elements in colour and the rest as ghosts. Reinforcement is checked against
  reinforcement only: it is always in concrete.
- Overlaps deeper than a limit (10 mm to start with), distances shorter than one, and free height
  lower than one. What is thinner than the limit counts when it is gone right through (a pipe
  through a steel web). Exact on the triangles, terrain included, in several workers at once.
- The list grouped by categories, types, element, level or status; new, active, accepted and
  resolved, with notes, kept in Save file and Views; Excel.
- A type (in every category) or one element left out of a check, from a clash or in the form; a new
  check starts from the filter while one is on; overlaps, touching and gaps told apart in a check of
  distances (asked for on December 22, 2026: waterproofing against everything it lies on).
- Not yet: the volume two elements share (for what is counted twice in quantities); two elements'
  parts apart, by zone; a clash as an issue (with [BCF](#2-bcf-issues)).

## 2. BCF issues

- Issues on the model: a title, a description, a status, comments, and a viewpoint (camera,
  selected, hidden and coloured elements, cuts) that opens the view again.
- Import and export of BCF 2.1 and 3.0 (.bcfzip), so issues go to and from Revit, Solibri,
  BIMcollab and others. Elements are named by IFC GlobalId; our exports have Revit's UniqueId,
  which the IFC exporter turns into the same GlobalId.
- A clash (1.) can become an issue.

## 3. Zones and Parts (like Revit Parts): built

Decided (grilling, December 10, 2026), built in this order, each step tested and published:

1. The cut: closed solids split exactly by planes, the cut faces closed, volumes that add up.
   Done.
2. Zones in the scene, made three ways: a box (from the Box cut), a band between two heights,
   or a split along a line picked by two points (every N m, or at listed distances). Parts
   drawn, selected and inspected, each with its own Look; Show Parts / Original / Both; Undo;
   Save file keeps the Zones and cuts again when it opens. Done.
3. Parts everywhere else: Filter, Colour by and Quantities by Zone; Own parameter values on
   Parts and on Zones; Export to Excel. Decided (December 11, 2026):
   - Quantities follow Parts visibility and never count twice: Show Parts and Show Both count
     the Parts and the Elements not cut, Show Original the Elements.
   - The Filter matches a Part on its own values (its Zone, its shared numbers, its own
     values); Zone is a facet; the results list names a Part "Type · Zone 1"; an Element
     wholly inside a Zone matches that Zone.
   - A Zone's values are typed in the details panel, opened by a Values button on its row,
     with the same fields as an Element's.
   - Export to Excel with values: Parts on the Values sheet by their key
     (`<Element key>~z1`), the Zones on a sheet of their own by name; Import reads both.
   - Colour by Zone: a Part takes its Zone's colour, an Element wholly inside a Zone that
     Zone's, an Element outside every Zone is "(none)".
   Done.
4. Lines drawn on a face of an Element, as Revit's Divide Parts: straight lines from edge to
   edge or closing a shape (a short end is carried on to the edge), cutting square to that
   face; each piece between them is a Zone.
   Decided (December 11, 2026):
   - A sketch divides the selected elements, or the filter's, else the Element whose face was
     clicked (not every Element the pieces cross). Changed in step 5.1: the filter's became
     those shown.
   - + Sketch in the Zones card, a click on a face for its plane, points clicked (snapping as
     Measure does); double-click or Enter ends a line, the first point clicked again closes a
     shape; the pieces show while drawing, a short end carried on dashed; Finish makes the
     Zones, Cancel or Esc drops the sketch.
   - A sketch is not edited afterwards: Undo, or remove its Zones and draw again (editing it,
     as Revit's Edit Sketch, is for later). Changed in step 5.6: Edit sketch draws it again.
   - It cuts straight through the Element, square to the face.
   - Its pieces are Zones named as the others ("Zone 5"), the list saying which sketch they
     came from.
   Done, with: Esc drops the line being drawn first, then the sketch; Backspace takes back a
   point; points go to the sketch's own points and lines and to the face's edge; the Hide /
   Isolate / Cut bar is out of the way while drawing. Fixed with it: Explode, Fit model and the
   model tree take an Element shown as its Parts as shown, and isolating an Element isolates
   its Parts. Fixed after (December 11, 2026): Finish on a big face (a 100 × 150 m slab with a
   curved edge, 7 pieces, 544 elements matched) hung the page; a sketch's pieces now cut only
   where their edges cross an Element (half a second for all 544), and an Element reaching
   less than 3 cm past an edge is not cut there (such wedges are where Revit drew a curve's
   chords differently on two faces).
5. Drawing tools for the sketch, as in Revit's sketch mode. Decided (December 11, 2026), built
   in this order:
   1. Which Elements a new Zone divides, for every kind: the selected; else, when the filter,
      Hide, Isolate or a File switched off leaves some out, those shown (not the Hidden ones,
      not the Ghosts); else the Element drawn on (a sketch) or every Element it crosses (a box,
      heights, a split). Done. Since December 22, 2026 the form shows which it is and it is chosen
      there before Finish (this element, the selected and more by clicking, those shown, all),
      instead of Finish asking when a shape reached past them.
   2. Seeing the plane and drawing to it: a faint grid on the face while sketching (1 m, 0.1 m
      or 10 m by zoom; snapping to it only when switched on in the sketch card) and the face's
      edge drawn sharp; a line's direction snapping (within about 3°) parallel or square to the
      edge or line it starts from or the last one the pointer passed over, and to the face's own
      axes, a dotted guide with ⊥ or ∥ showing it, Shift keeping only those directions; the line
      being drawn showing its length and angle by the pointer, a number typed and Enter putting
      the next point at that length. Done, with: the grid white on a dark element; a length typed
      and a click puts the point at it the way clicked; a rectangle's size typed as 3 × 2.
   3. Pick edge: an edge of the face (a curved edge taken whole) or a line drawn, and an offset
      typed (positive into the face), for a line along it at that distance. Done, with: from a
      line drawn the side pointed at; the offset kept for the next; a line off the face none,
      one partly off it kept to the face; a curve's chords taken whole while each turns less
      than 25° (a circle in 16).
   4. Lines moved before Finish: a line clicked shows its distance to the nearest parallel edge
      or line; dragged, or that distance typed, it moves parallel; an end point dragged; Delete
      removes it; Ctrl+Z and Ctrl+Y step through the sketch. Done, with: a Modify tool; the
      stretch clicked is the one moved, its ends sliding along the stretches next to it (a
      rectangle's side moved keeps it a rectangle); Delete takes out that stretch (an open line
      falls in two, a closed one opens); a drag snaps to the grid's step; the lines drawn white on
      a dark element; the sketch's materials kept, so a redraw compiles no shaders (a drag on a
      big face about three times quicker).
   5. Labels on the face after Finish: each piece's Zone name and area, switched on and off in
      the Zones card. Dimension lines kept on the face and text notes are for later, if wanted.
      Done, with: the label in the middle of the largest convex part of its piece (inside an L
      or a ring); it goes with the Part on the face drawn on (a Zone cuts straight through, so
      the slabs under it, exploded their own way, have Parts of it too) and shows while that
      Part shows. The switch is not saved with Views or the file.
   6. Edit Sketch after Finish: the sketch's lines saved with its Zones (a change to the saved
      format; older files still open); Finish then cuts again, each Zone keeping its name, own
      values and hidden Parts where its piece stays mostly the same. Done, with: "mostly the
      same" is over half of each in the other, so a piece cut in two halves keeps neither; a
      Zone kept keeps its place in the list and its Elements, a new piece divides the sketch's;
      the face is found again on the Element drawn on (its key saved with the lines); Edit
      sketch opens in Modify; sketches from older files cannot be edited.
   A rectangle (two corners, square to the face's axes or the edge snapped to) comes with step
   2; circles and arcs later.
6. Stations of an IFC 4.3 alignment axis for the split along a line. Decided (December 11,
   2026): the axis chosen in + Split from a list of the alignments by name, or clicked; cut every
   N m on round stations or at stations typed (1+287.5 or 1287.5); between two stations a band
   cut by vertical planes square to the axis in plan, following the curve, the first and the last
   open (the vertical alignment not used); each Zone keeps its own copy of its stretch of the
   axis, so it cuts with the IFC removed (a new kind of Zone in the saved file: an older viewer
   skips it); named by its stations ("1+260 – 1+280"). Done, with: the round stations only
   between the first and the last station of the Elements the split divides, the open ends a
   metre past them; a band as wide as those Elements reach each side (and a metre), kept within
   nine tenths of the radius on a tight curve so its sides do not cross; the way the axis runs
   from its points alone (files keep no headings), exact along straights and circular arcs; a
   name taken gets (2).
7. Asked for on December 14, 2026, done the same day:
   - Units in Settings (the gear by Fit model, where the grid button was; the grid moved into
     Settings, with the theme): length in m, cm, mm or km, area in m², cm² or mm², volume in m³,
     dm³ or cm³, weight in kg, g or t, each with its decimals; metric only. They are for what the
     viewer measures and works out and for lengths typed; point coordinates stay in metres,
     stations as 1+260, parameter values as the file writes them; kept in the browser, not in the
     file. Quantities adds up a column of lengths, areas, volumes or weights in them once that
     kind leaves its default.
   - Each Zone's totals in its row (Volume and Area at first; any number that adds up over Parts
     can be picked), and Quantities by zone.
   - The sketch's grid at a spacing typed, X and Y apart along the face's axes; empty: by the
     zoom as before.

Zones work, but need more testing on real models (see 6).

The rules:

- A Zone divides every Element it crosses, or only its own Elements (selected, or those shown
  when some were left out, when it was made; kept by Element key). An Element wholly inside a Zone is not
  cut but counts for it; what is outside every Zone is one Part with no Zone; where Zones
  overlap, the one higher in the list wins.
- Each separate bit of a cut Element is in the Zone it lies in. A sketch's own face edges do not cut
  the Element drawn on, but do cut every other one (a review, December 22, 2026).
- Ctrl+Z takes Zones and Hide / Isolate back in the order they were done; a Zone put back has its
  hidden Parts hidden again. While a box is edited it steps through that box's changes.
- A Part: Zone, its share of the Element's volume measured exactly; the Element's numbers that
  add up (volume, area, mass, a length along it) shared by that share and marked "shared"; its
  other values (thickness, heights, texts) the Element's. A Part's Volume is the Element's own
  Volume times that share, so the Parts add up to Revit's figure. An Element that is not a
  closed solid is cut too, its numbers shared by surface area, and marked.
- Values: a Part's own, else its Zone's, else its Element's. An Element wholly inside a Zone
  shows the Zone's value when it has none of its own.
- A Zones button on the toolbar opens the list of Zones (rename, reorder, delete, show its box) with
  the Parts visibility switch. Quantities can group by Zone.

As first written:

- Zones drawn as boxes or between planes (a pour sequence, a segment of a deck, a level band),
  cutting the elements they cross into parts.
- Each part with its own volume and area, a zone parameter, and its share of the element's
  parameters, for quantities by zone.
- The cut is exact (the closed solids are split, not just hidden), so volumes add up to the
  element's.
- Parts behave as they do in Revit. Each part can be selected, hidden, isolated, filtered and
  coloured on its own, and has its own quantity parameters. A switch chooses Show Parts, Show
  Original or Show Both, and Show Parts is the default.

## Areas on faces (formwork, paint): built

Asked for on December 22, 2026: click faces of elements, each becoming an item for Quantities with
its own parameters. In three steps, each published on its own:

1. Clicking whole faces. Done.
2. Cutting an Area by lines drawn on it. Done, for flat faces.
   - Openings smaller than a limit of the Area type not deducted. Done.
   - A switch between the full face and the part of it the elements against it leave. Done, for flat
     faces.
3. Drawing a shape on a face, for a piece of it only. Done, for flat faces.
4. Splitting an Area at the Zones it crosses, a shape too. Done, for curved faces as well: a round
   column by pours is one split at zones between heights.

Decided:

- A click takes the whole face, or with Cut by elements on, the part of it clicked; a curved side is
  one face. Each face is an Area of its own
  (formwork and paint are counted face by face), not one Area for a room.
- Every piece of a cut Area becomes an Area; the ones not wanted are taken off. The lines are kept,
  so a newer version of the file is measured again with the same cut.
- Openings are taken off and shown; a door is one too, though it only bites into the wall's edge.
- Openings under an Area type's limit are not deducted: each by its own whole size, also when a line
  or a wall divides it; one of exactly the limit is deducted. Without a limit all are.
- Cut by elements marks the part clicked, one click for each part. Everything cuts but doors,
  windows, furniture, railings, pipes and the like, Hidden or not, in any file. A covered spot
  inside the face (a column, a beam's end) is taken off with the same limit, and shown on its own as
  Covered by elements: the openings were bigger than the face's own before (December 22, 2026).
- Where two faces share a corner in one plane, the area marked first keeps it. Two full faces both do.
- One element's face counts once for a type: an area on a zone's part and a shape on all of the element
  share it the same way, and an area given a type its face has already stays as it is. With Full face
  on, a click takes the place of the parts by elements there (a review, December 22, 2026). Their own
  numbers that add up go with their m²: the full face has the sum (December 25, 2026). It takes only
  what it marks itself; what others have beside that stays, with its share (December 25, 2026).
- An area whose clicked spot is covered or cut out by a change goes on as what is left of it.
- A shape marks only what is inside it; the rest of the face stays unmarked. On a face with an Area of
  that type already, the shape cuts that one, so nothing is counted twice.
- Shapes drawn again leave every Area on the face that they do not change as it is, the rest of the face
  too when that was clicked. The m² that change hands take their share of an Area's numbers along; a shape
  only moved keeps its own. What was taken off stays off (December 25, 2026).
- Split at zones is a switch for what is marked from then on, and one in the details for Areas marked
  before. The pieces are worked out from the Zones each time, so they follow them; what is in no Zone
  is a piece too. An opening divided by a Zone counts by its whole size for the limit.
- When a file changes the cut is worked out again, and the card says which areas changed.
- When a newer version has an element somewhere else, its Areas, lines and shapes go along, and what is
  done after that is as if it had always been there. On an element that is longer now they stay where
  they are from the end that did not move; an Area on that end goes with it (December 25, 2026).
- Areas are counted with the elements in Quantities, with a switch: Elements, Areas or Both.
- An Area does not repeat its element's own parameter values: numbers would be added up twice.
  By pour: Split at zones, or group by Zone.

## 4. Converter .exe, only if needed

The browser opened a 600 MB IFC (40,000 elements) in about 16 s with 1.4 GB of memory, so a
separate converter is not needed now. If a file is too big for the browser, a portable
`PBConvert.exe file.ifc` (the same converter on Node, reading the file in pieces) would write
the saved page directly.

## 5. DWG and DXF files from Civil 3D: built

Asked for on December 10, 2026 (much of the work is in Civil 3D). Researched and decided
(grilling, December 14, 2026); the research, with a run on real Civil 3D 2022 drawings, is in
the private research repo (`docs/dwg/`).

Decided:

- Read .dwg and .dxf in the page, offline, with acad-ts (MIT, a TypeScript port of ACadSharp),
  packed into every page like the IFC engine and unpacked only when a drawing is added, behind a
  converter of our own (`src/dwg/`) so another reader can replace it. ODA File Converter on the
  PC (DWG to DXF) is the fallback for a drawing it cannot open.
- Only free and open source code in the page: MIT, MPL or Apache licences, no GPL.
- Our own Civil 3D work goes through DWG too: Civil 3D 2022 is in use, without the IFC 4.3
  export. A Civil 3D add-in button (like Export 3D HTML in Revit) is a later chapter.
- What is read first: meshes (polyface and polygon meshes, 3DFACE, MESH), linework (lines,
  arcs, circles, ellipses, splines, 2D polylines at their elevation, 3D polylines), points,
  blocks, and Civil 3D objects through their proxy graphics (the shapes AutoCAD saves with
  them). Text comes second. Hatches are left out, counted in the File's details.
- 3DSOLID, REGION and BODY are read too: acad-ts gives their ACIS data (SAT text or SAB binary)
  and a reader of our own meshes it (`src/dwg/acis.js`, `acismesh.js`); no free reader does
  that in the page. Revit writes its solids as polyface meshes unless its DWG export is set to
  ACIS solids. Decided December 15, 2026, with a real drawing of such solids: flat faces,
  cylinders and cones, spheres and tori are meshed, and spline faces kept as an exact B-spline.
  December 26, 2026: those kept by how they were made (a loft, a sweep) too, from the B-spline that
  ACIS keeps near them, when the face's own edges lie on it; else they are left out and counted in
  the File's details. The exact ones may go all the way round, with no edge where they meet
  themselves; a solid whose exact face lies beside its own edges has no volume.
- Solids are for quantities too: each edge is sampled once and the faces on either side share
  its points, so a solid stays closed, and a closed solid's volume is its Element's computed
  volume (`volume_m3`, as an IFC element's), for Filter, Quantities and Zone totals: from the
  faces themselves (the triangles' volume and what the faces bulge out of them), not off by the
  1 mm the triangles may stray. A region, or a solid with a face left out, has none. Never a
  guess: a solid so thin that what is known of its lofted faces may be more than 0.1% of it has none
  either, and the element says why.
- Civil 3D corridors come as solids through Civil 3D's Extract Corridor Solids. A drawing of that
  (December 23, 2026): the volumes are Civil 3D's own, and the property sets come along, read as
  parameters (`src/dwg/propsets.js`).
- DWF and DWFx are out of this chapter; a 3D DXF covers that case with the same reader.
- One Element per entity; a block insert is one Element, its block name the Family. Category
  is the layer, Type the kind of entity; colours ByLayer and ByBlock resolved; layers switched
  off or frozen start Hidden; the Tree goes File, layer, Element. The Element key is the
  entity's handle.
- Civil 3D objects: one Element per object per layer its parts are drawn on (a TIN surface's
  triangles under C-DTM Triangulation, its border under C-DTM Boundary), the key the handle
  and that layer. Civil 3D's names are not in the shapes saved, so an Element is named by its
  kind and handle, Type the kind ("TIN surface"), Family "Civil 3D".
- Civil 3D annotation (section views, data bands, sheets, label groups, quantity take-off
  sections) is skipped by its kind and counted in the File's details: it is 2D drawing in plan,
  far from the model, sometimes at absurd coordinates.
- A surface saved without triangles (its style showed contours) comes as its contours, and the
  File's details say to give it a style that shows triangles in Civil 3D and save again.
- Lines and points go into our .glb as glTF line and point primitives, drawn by the viewer in a
  batch of their own: clicked, hidden, ghosted and coloured like any Element, Measure snapping
  to their ends. New extras: on the root `source: "DWG"`, `drawingUnits` and `layers` (name,
  colour, on, frozen); on an Element the handle, layer and kind in the fields every Element
  has (`id`, `category`, `type`), and `block` for a block insert (README, File format).
- Placed by survey coordinates (East, North, height) when the drawing has a geolocation (on the
  grid; or a local grid, by its point and north) or lies more than 10 km from the origin, else by
  its own coordinates, switchable per File.
  Units from the drawing; a drawing without units is read in metres, with a choice in Files.

Built in this order, each step tested (December 14, 2026; 7 on December 15):

1. Done: acad-ts packed as the drawing engine, with its notice (built with its class names kept:
   acad-ts maps properties by them).
2. Done: reading a drawing (`src/dwg/read.js`): entities, blocks, colours, layers, units.
3. Done: Civil 3D objects (`src/dwg/civil.js`): parts per layer, surfaces as meshes, the skipped
   kinds, the "contours only" note.
4. Done: the .glb writer: line and point primitives and the new extras.
5. Done: the viewer drawing lines and points (`src/lines.js`).
6. Done: Files: .dwg and .dxf opened, placed (the survey switch), units, the Tree, the File's
   details.
7. Done: 3DSOLID, REGION and BODY: the ACIS reader and mesher (`src/dwg/acis.js`,
   `acismesh.js`, `nurbs.js`): flat faces, cylinders and cones, spheres, tori and spline faces,
   and closed solids' volumes.
8. Done: README, the DLL's test pages, a run on real drawings.
9. Done, December 22, 2026: a code review of the import, its findings mended, each with a test
   (rounded pockets, the origin, blocks on layers switched off and more). Left as it is: a DWG
   damaged in some ways keeps acad-ts reading without end, and Files has no Cancel for it.
10. Done, December 23, 2026: a drawing opens on its elements, not on a few left far away
   (`src/strays.js`), and one saved with PROXYGRAPHICS off says so.
11. Done, December 23, 2026: property sets as parameters.

## 6. UI optimisation

Noted December 14, 2026, to plan before building:

- Phones: the toolbar and the tool panels (one at a time now), the details sheet over them, and
  the Settings card under the title.
- Side panels that grow long, Zones above all (its list, totals, the four ways to add zones
  and the sketch's form in one column): fold parts away, or split into tabs.
- The same forms and buttons across tools: + Heights, + Split and + Sketch, Measure's modes,
  the Cuts card, Files' move.
- Zones tested more on real models: a split along an axis whose band width comes from the
  elements' boxes, tight curves, sketches on big faces with many lines, the totals against
  Revit's Parts schedules.

Done December 16 and 17, 2026, as the user asked:

- The top bar, the tools down the left, one panel at a time floating over the 3D view (as in
  Dalux), as tall as what is in it; the view keeps its size. Properties floats on the right
  while something is selected; Hide, Isolate and Cut in a bubble at the clicked point; a
  right-click menu on the model.
- After the user tested zones on a bridge model:
  - labels for every zone, not only sketched ones;
  - the Filter's rows, IDs and buttons kept inside its panel;
  - while a sketch is drawn or edited, the Zones panel shows only its commands (Finish first)
    and its own zones, and the + buttons sit above the list;
  - Cuts on the rail, with Remove cuts in the top bar.
- Then, the same day: a right-click shows only its menu (the bubble back when it closes); Edit
  box on a box zone: its box with the Box cut's arrows, snapping as they do and cutting
  nothing, or turned by degrees typed; Finish cuts again, the zone keeping its name, values and
  hidden parts (one Undo), Esc leaves it.
- With a real drawing of pour joints (many short lines, rarely closed): Pick line's Every line
  on its layer takes all the lines of the layer, open ones too, joined end to end, those that
  come onto the face, so a slab is divided into its pours at one click; slivers (where a joint
  is drawn twice a few cm apart) show red, and Join them (the user's choice of three) joins
  each to the piece beside it, kept with the sketch.

Asked for on December 21, 2026 (agreed in a grilling round), one at a time:

1. Quantities: a Group by or a column dragged by its chip or its header to another place, or
   from Group by into Columns and back; Ctrl+← →; the sort stays on its column. Done.
2. The Box cut: a side snapped (to a face, a corner or a zone's side) or aligned clips 1 mm
   outside it, so the face it lies on stays drawn; kept until the side moves, in views and files.
   Done (Add cut on a face too).
3. The Box cut's arrow prompt: Align to a face (a side arrow: a vertical face, the box turned about
   its centre the smaller way, that side onto it; top and bottom: a level face's height; a sloped
   face: a note); in Edit box too. Done (of the two turns that put the side along the face, the
   one that leaves it facing the face, so the side clicked is the one that goes onto it).
4. Quantities: a header click sorts the whole table; with two Group bys the blocks follow the
   column too (numbers by their subtotal, text by their first row), the subtotals kept. Done
   (dates by the clicked column in time, as the grouping has them).
5. (Asked the same day, before testing the four.) Colour by: a Transparency with the colour, in
   the legend's colour picker under both tabs, 0 to 90 % as Revit's Surface Transparency; the
   elements drawn see-through in their colour and still clicked; remembered and in views. Done.

Tested on December 21, 2026, and fixed the same day:

1. Quantities: Count moves and is removed like any column (+ Count brings it back). Done.
2. A zone's side put onto a face (snapped or aligned) took a paper-thin Part of the element on the
   other side: an element less than 1 mm into a zone, or past it, is not cut by it now. Done.
3. The Box cut's arrows: a side dragged snaps to an edge square to it under the pointer too, and
   the prompt has Fit to an element (the side to where the element clicked ends). Done.

Still open: a mode bar, and Quantities as a drawer (it would shrink the view, so ask first).

### Full screen on phones

Asked for on December 30, 2026, after a try on a real phone held sideways (891 × 411). Under the
browser's bars the page is 231 px high there, and the top bar, a panel, the details and the bubble
leave nothing of the model to see.

- A button for full screen: the browser's bars go away, the viewer's own bars fold to a few small
  buttons, and the model fills the screen.
- A panel opens over the model when its button is tapped, one at a time, and × closes it.
- A tap selects. Hide, Isolate and Cut stand in one small row at the edge, not in a bubble over the
  model or over a panel (now, sideways on a phone wider than 715 px, the bubble lies over the panel).
- The phone's Back leaves full screen first, and the page stays.

To decide: whether it is for phones held upright too, and whether it starts by itself when the phone
is turned. To check: a page on an iPhone may not be allowed to go full screen. PB Viewer added to the
home screen has no address bar already.

## 7. Selection sets

Asked for on December 22, 2026: selection sets like in Navisworks. Nothing is decided yet; to go
through before building:

- Navisworks has two kinds: a selection set keeps the elements that were selected; a search set
  keeps what was searched for, so elements that come with a newer version are in it too. Here that
  would be the Selection, and the filter, each kept under a name.
- Where a set would be used: selected, hidden, isolated or coloured with one click; a side of a
  [clash check](#1-clash-check-built), or what a check leaves out; what a zone divides; a filter
  value in Quantities.
- Kept in Save file, followed by element keys through a Replace, and in folders if there are many.

## 8. Alignments with stations

Asked for on December 23, 2026: to open alignments with their stations, and to split elements into
zones along them. The user wants both ways in: IFC 4.3, and the Civil 3D drawing itself.

- **IFC 4.3**: there already. The axis is drawn with its stations, and **+ Split** cuts along it,
  every N m or at typed stations ([Zones](#3-zones-and-parts-like-revit-parts-built), step 6). To
  test on a real alignment; Civil 3D 2022 itself writes no IFC 4.3.
- **Civil 3D drawing (.dwg)**: missing. Looked at in four real drawings (December 23, 2026): one saved
  with its shapes (PROXYGRAPHICS 1) has an alignment's lines and arcs exactly, with the arcs'
  radii, in plan at height 0. Its stations are not with it, but where station labels were shown
  their texts are saved with their places ("1+20", "PC: 1+23.45"), so the stations can be read off
  them. Without labels the start station and the direction would have to be typed.

To go through before building:

- How the lines and arcs of an alignment are told from what its style adds (ticks, arrows, tangent
  extensions), and joined into one axis; labels that disagree with the lengths along it are said,
  never guessed over.
- Spirals: whether they are saved exactly or as short lines, and the cuts square to the axis on them.
- Station equations (a jump in the stations along the way), and stations in feet or in metres.
- The height: from the profile, if a drawing has it readable, or typed; today's cuts are vertical and
  need none.
- LandXML as a third way: exact lines, arcs, spirals, stations and profile, if the drawing falls short.
- A polyline of a drawing, or an edge of the model, taken as an axis with a start station.
- The axis kept in Save file, and what happens to its zones when a newer version of it comes.
- The station and the offset of a point picked on the model, for reading and for own parameters.

## 9. More from an IFC: wall layers, openings, surfaces

Asked for on December 23, 2026. Written and tried once, on a viewer of December 9, 2026, and kept
outside this repository; to be fitted to the viewer as it is then, and tested on real files:

- **Layers as elements.** A wall, floor or roof written with one solid per layer (as Revit's IFC
  export writes a layered one) becomes one element per layer, with its material, thickness, volume
  and surfaces, under the wall in the Tree. One written as a single solid stays one element.
- **Openings.** A door or window gets the width, height, depth and area of its opening, and the
  heights of its sill and head; a wall gets the number of its openings, their area and a list.
- **Surfaces.** The top, bottom and side surface of each element beside its whole surface, and the
  half of the sides (one face of a wall), all without the openings.

To go through before building: what a zone, a clash check, Areas and Quantities do with a wall that
is now several elements (nothing may count twice); whether the splitting can be switched off for a
file; what a page saved before keeps; and Areas' own openings beside the IFC's.

## 10. Drawings in 2D, as in CAD

Asked for on December 30, 2026: now that drawings open in PB Viewer, to look at them in 2D as in
CAD. Today its model space is shown in the 3D view, at its own heights. In two steps:

1. **The drawing alone, flat.** Seen straight from above without perspective: dragging moves it, the
   wheel or two fingers zoom, nothing turns it. Its layers in a list, to switch on and off. Measure
   and its snaps, Filter and the details work as in 3D.
2. **2D and 3D together.** The drawing flat in one half and the model in the other: what is selected
   in one is selected in the other. A plan of the model itself at a height, under the drawing, would
   belong here too.

Needed before it looks as in CAD: texts (#98), and points, wide polylines and filled hatches (#97).
After them: pattern hatches, line types, dimensions, leaders and tables, all left out today.

To go through before building: whether a drawing opens in 2D by itself; whether the sheets (layouts
with their title blocks and viewports) are wanted beside model space, the biggest part (the drawing
engine knows them, the viewer reads only model space); Civil 3D's sections and profile views, which
are left out today as they lie far from the model; how the two halves fit on a phone.

## Smaller things noted on the way

- Cut by elements on a face where a zone cuts through a big slab, with hundreds of elements against
  it, takes about a second when the pointer rests there (December 22, 2026).
- In a zone's sketch the pointer can snap to a corner of something far in front of the face, and the
  point lands elsewhere on it. Drawing on an Area no longer does (December 22, 2026).
- Feet and inches in Settings > Units (metric only for now, December 14, 2026).

- Selecting with a dragged rectangle, as in Revit: dragging turns the view now, so it needs a
  key held or a button (noted December 10, 2026).
- Less memory, next steps (December 9, 2026: the .glb is kept gzipped and Ghosts need no copy,
  which took a 282 MB IFC from 694 to 433 MB):
  - The shapes used for clicking and measuring could share the drawn copy's memory (about
    90 MB more on that IFC); it ties clicking to three.js internals and to the lighter
    versions, so it waits until memory is a problem again.
  - Element data is held more than once: as text in the .glb (43 MB on that IFC), as the
    parameters read from it, and as search text built at load (20 MB), which could be built on
    the first search instead.
- Smaller saved files for phones without changing the geometry (positions stored as integers
  in their element's frame, normals rebuilt from flat faces), so a big converted IFC opens on a
  phone.
- A station interval to choose for alignment axes (now chosen from the length), and the
  station of any point picked on the axis.
- Older IFC4x1 / IFC4x2 alignments (`IfcAlignment2DHorizontal` …), if such files turn up.
- Opening .ifc files from Explorer with PB Viewer (a file handler of the installed app):
  decided against for now.
- Compare versions: after a Replace, show what changed (new, gone and moved elements, changed
  parameters) in colour.
- Export 3D HTML from Revit straight into an existing saved page ("Update an existing page"),
  replacing its matching model and keeping its views.
- Moving an old saved file onto the newest viewer with its views, through Add file or an
  "Update this file" button. A saved page always opens with the viewer saved inside it, so
  old files never break, but they don't get new features either. Views saved before Element
  keys name elements by position, so they need a one-time conversion.
- Found while planning the Look (see CONTEXT.md), left as they are for you to decide:
  - Ghosts can't be clicked. Revit lets you select halftone elements.
  - Undo covers Hide, Isolate and unticked legend rows, but not the filter or the colours.
  - The screen calls Ghosts "transparent" in two places: the Ghost cube's tooltip and the
    count in the visibility bar.
