# Export 3D HTML (Revit → three.js)

Exports the elements visible in a Revit 3D view to **one self-contained .html file**.
It opens by double-click in any modern browser, works offline and can be emailed.
In the file you can orbit the model, click elements to see all their parameters,
explode the model and filter it by properties.

- Button: **PBTools → WIP → Export 3D HTML** (pyRevit, IronPython)
- Core: `src/RevitThreeExport` (C#, one DLL for Revit 2021–2024 on .NET 4.8, one for 2025+ on .NET 8)
- Viewer: `viewer/` (three.js 0.187.0, bundled into the DLL), also **PB Viewer** on its own:
  the same page with **Add file** opens IFC files and other exports next to each other in one
  scene (see [Several files and IFC](#several-files-and-ifc))

## Use

1. Open the 3D view to export, or start the button from any view and pick a 3D view.
2. Choose options:
   - **Include linked models**: elements of loaded links shown in the view.
   - **Include type parameters**.
   - **Include rebar**: rebar is often most of the triangles. Leaving it out made the
     test bridge 19 MB instead of 50 MB. A bar's volume, and so its mass, is Revit's
     *Reinforcement Volume*, as in a reinforcement list, not that of the bar as drawn (see
     Known limits, "The volume").
   - **Open the file when done**.
3. Choose where to save. The progress bar has **Cancel**. Nothing in the model changes,
   and no transaction is opened.

What gets exported is what Revit draws in the view: hidden elements and categories,
filter visibility, phase filter, section box, detail level and links are respected.
Colours come from the materials, not from view overrides.

### In the browser

| | |
|---|---|
| The layout | On a PC or tablet: along the top the title (⌄ folds the model information away), what is hidden with **Undo** and **Show all**, **Quantities**, **Save**, **.glb**, ⚙ **Settings** and **Fit model**; down the left the tools (Files, Explode, Filter, Colour, Measure, Zones, Views), each opening its panel over the 3D view, one at a time, as tall as what is in it (drag the panel's right edge to make it wider or narrower, kept in this browser); the view keeps its size, and the model below a short panel can be clicked. **Properties** comes up on the right while something is selected, as tall as what is in it; **»** folds it away to a tab on the right edge (kept in this browser); the panel on the left narrows when the two would meet. When the window changes size, the view stays fitted to the whole model until you move it. **Fit model**, **Zoom to** and a saved view fly there in half a second, on a slow PC too (at once when the system is set to reduce motion). Phones have a layout of their own: the tools in a row, one panel at a time under them, the details from the bottom up, all over the view. A panel opens as tall as what is in it, up to 70 % of the room under the tools; drag the bar on its lower edge to make it taller, down to the bottom of the page, or lower (the next panels are as tall, until the page is closed). The details go up over the tools and the title when their top edge is dragged up, and Quantities too; dragged down, the details first get as low as they opened. **Fit model** (an icon there) and **Zoom to** put things into what the panels leave free, when that is enough to see something in. With a panel open and something selected, both are in sight and each scrolls, and the bar between them shares the room: the details get lower to make room for the panel, for **Settings** and for a top bar that has a lot to say. The details close with **×**, a swipe down on their title and the phone's Back button, which clears the selection; a zone's **Values** close the same ways, on their own: what was selected stays so, its details come back, and the next Back closes those. Held sideways, a phone has the PC's layout, and its Back button does the same as upright, also when the phone was turned in between. A small one (up to 715 px wide held so) has an open panel, or Quantities, and the details beside each other, half of the room each, one panel at a time, with the buttons of the top bar as icons. On all phones **Hide**, **Isolate** and **Cut** are in the details |
| **Files** | **Add file** (or drop files on the page): IFC files (.ifc), drawings (.dwg, .dxf), our exports (.html) and their .glb, one scene with all of them (a .glb of another program comes as one element). Each file: show / hide, zoom to, **move and rotate** (typed metres and degrees; **Pick 1 point**: a point on this file, then the same point on another, moves it; **Pick 2 points**: two points on this file, then the same two on another, moves and rotates it), **Replace** with a newer version (any .ifc, .dwg, .dxf, .glb or .html: it keeps its place, move and eye, and views, hidden elements, the selection and measurements carry over to the elements still in it, matched by Element key; it asks first when fewer than half are found; a note says how many were kept, new and no longer there, and how many elements and parts no longer there had own values, which Save file leaves out, with **Undo**. Every version replaced is kept until the page closes, however many there are: **Back to the previous version** on the file goes back one at a time, and what was hidden or isolated on elements only that version has is so again), remove (×: **Undo**, and a dimmed row to **Put back** the file as it was, its hidden parts and areas too, until the page closes; Save file writes only the files in the scene). <kbd>Ctrl</kbd>+<kbd>Z</kbd> puts back a file taken out and undoes a Replace as well, after several of them one version at a time, with what was done between them in its order. A move is typed as any length (`12,5`, `2500 mm`), a rotation in degrees (`12,5`). A second file of the same name is called "Bridge (2)", so Filter, Colour and Quantities tell them apart. Of a saved page only its files come in: what else was made in it (zones, areas, own parameters, views, clash checks) stays there, and the note says so; to work with that, open the saved page by itself |
| **Tree** (in Files) | each file down to its elements: an IFC by its spatial structure (project, site, building, storey) then IFC class; an export by level (lowest first) then category. Ticks hide by hand (**Undo**, **Show all**); a file's tick switches the file off or on, as its eye in **Files**, and <kbd>Ctrl</kbd>+<kbd>Z</kbd> takes either back too, as **Undo** does while the top bar shows it, and an alignment's tick; ticked while the file is on but all of it isolated away or hidden by hand, it shows the file's elements again, beside what is isolated; each row can **Isolate** or **Zoom to** (**Isolate** on a file that is off switches it on, and **Undo** off again); clicking an element in the model opens its branch; arrow keys move, open and close |
| Click / tap | inspect an element in **Properties**: parameters, materials, **Copy** ID, **Zoom to**; **Hide**, **Isolate** and **Cut** in a bubble at the clicked point (in the details on phones). What is selected is drawn tinted blue and see-through, so what is behind and inside it shows. <kbd>Ctrl</kbd>+click (on the model, in the filter's list or the model tree) adds an element or, when it is selected already, takes it out; <kbd>Shift</kbd>+click takes one out; Hide, Isolate, Cut, their keys and <kbd>F</kbd> then act on all of them, and a view keeps them. The details then list them with their total volume: click a name for its properties, × takes it out, **Copy IDs** copies their IDs for Revit's *Select by ID* (elements of linked models and IFC files are left out). On phones held upright the details come up from the bottom: close them with ×, a swipe down on their top edge, or the phone's Back button (which closes them held sideways too) |
| Right-click | on an element: it is selected (if it is not), and a menu at the pointer has **Zoom to**, **Hide** and **Isolate** (this element, same type, family, category or level, and with several files the same file) and **Cut** (**Add cut**, **Box cut**); **Show all** when something is hidden by hand, also on empty space. The bubble steps aside while the menu is open and comes back when it closes. A right-drag pans, without the menu |
| ⌄ next to the title | folds the model information away (folded at first on phones). Folded, a long title (several files) is cut off on one line, whole on hover; opened, it shows whole |
| ⚙ **Settings** (by **Fit model**) | open under the title: **Show the grid** (a view and Save file keep it); the **Theme**: Auto (as the system is set), Light or Dark; **Units**: length in m, cm, mm or km, area in m², cm² or mm², volume in m³, dm³ or cm³, weight in kg, g or t, each with its decimals (a unit chosen starts with the same step: 3 decimals of a metre, 0 of a millimetre). **How to write numbers**: the table of what can be typed and how it is shown ([Numbers](#numbers)). The units are for what the viewer measures and works out (Measure, cuts, file moves, the title card's size, element volumes, the Zones' heights, lines, areas and totals, the sketch, the colour legend) and for lengths typed (in the unit chosen, or with their own: `2500 mm`, `2.5 m`); Quantities adds up a column of lengths, areas, volumes or weights in them once that kind is changed from its default (until then each column stays in the unit the file writes it), and so does a number range in **Colour**. Point coordinates stay in metres, stations as `1+260`, and parameter values as the file writes them. The theme and the units are kept in this browser for every PB Viewer page; **Metric defaults** goes back to m, m², m³ and kg. **Work out the mass from densities**: on to begin with; off, a Mass is only the one a file gives, or an own parameter Mass, and wherever one is missing by it the page says that the densities are off (the details, a zone's row and Values, Quantities and its Excel file, a filter rule, the colour legend); what was typed in the list stays. It is kept as the densities are: in this browser, and by Save file; a file saved without it opens with it on. **Densities**: the materials in the scene, how many elements have each, and its density in kg/m³, guessed from its name (concrete and beton 2500, steel and čelik 7850, asphalt 2400, ...) until one is typed (one that can't be read stays in its field, in red, with a note that says how to write it); those whose name says nothing come first, marked. While a Mass in a zone's Values or in Quantities is not complete because of them, a warning beside it says how many materials have no density; a click on it opens the list at the first. Empty: the guess again. Those typed are kept in this browser for every page, and Save file writes them, so the file weighs the same for everyone |
| Drag / right-drag / scroll | orbit / pan / zoom; double-click or **Fit model** fits the view. With something selected the view turns about its middle, which stays where it is on the screen, and zooming steps by how far it is |
| <kbd>F</kbd> / <kbd>Esc</kbd> | fit the selection / clear it. One <kbd>Esc</kbd> closes one thing, what is on top: the preview of **Import…**, the colour picker or a ▼ menu, **Settings**; then it ends what clicks are for just now (a sketch, **Edit box**, **Measure**, **Click faces**), closes a zone's **Values**, and last clears the selection, or leaves a clash looked at. In a field of these, an own parameter's, one of **+ Add** or **Manage**, or the sketch's length it first takes back what is typed there |
| **Hide / Isolate** | the bubble at the clicked element, kept clear of the panels over the view, and there with Properties folded away too (in the details on phones), and the right-click menu. ▼ offers this element, same type, family, category or level, and with several files **Same file**. **Undo** and **Show all** appear in the top bar |
| Cube in the top bar | shows while a filter, a colour or Isolate is on. Pressed, what they leave out (outside the filter, isolated away, an unticked legend row, no value for the coloured parameter) stays as a faint transparent ghost instead of disappearing; ghosts cannot be clicked. **Hide** still hides. Remembered in the browser |
| <kbd>H</kbd><kbd>H</kbd> <kbd>H</kbd><kbd>I</kbd> <kbd>H</kbd><kbd>C</kbd> <kbd>I</kbd><kbd>C</kbd> <kbd>H</kbd><kbd>R</kbd> | Revit's keys: hide / isolate the element, hide / isolate its category, show all. <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes the last change: a hide or isolate, a file switched off or on (its tick in the Tree, its eye in **Files**), an alignment ticked off or on, what a view hid and switched (all of it at once), an own parameter's, a zone's, an area's, a clash's, a file taken out or replaced (each version is a step), a sketch, **Edit sketch** or an area's lines left with <kbd>Esc</kbd> or **Cancel** (open again, with the lines); when the card with its note is not open, the line at the bottom says what it was. The last 50 steps of hide, isolate and the eyes are kept; it says so when there are no more, and the next press goes on with the change before. <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> does nothing but in a sketch and in **Edit box**, where it steps on as <kbd>Ctrl</kbd>+<kbd>Y</kbd> does. The keys work after a tick or a slider too, not while something is typed; with **Settings** or the preview of **Import…** open, hide, isolate, show all, <kbd>Delete</kbd> and <kbd>Ctrl</kbd>+<kbd>Z</kbd> leave the model behind it alone (<kbd>Ctrl</kbd>+<kbd>Z</kbd> still takes back an import just made). While a sketch is drawn or a box edited, hide, isolate and <kbd>Delete</kbd> of areas are away |
| **Cut** (same bubble) | **Add cut**: a section plane on the clicked face, keeping what is behind it (it clips 1 mm past the face, so the face stays drawn). **Box cut**: a section box around the element, turned about the vertical to fit it in plan (a skewed beam, wall or deck; a column or round pier keeps a box square to the axes). Drag the orange arrows to move a plane or resize the box, the round arrow on its top corner to turn it in whole degrees. A side of the box dragged snaps when it comes within 10 px of a corner or a face square to it under the pointer (to its level), an edge of that face that runs square to it within 12 px of the pointer (a deck's end, a wall's upright edge; shown orange), or of a zone's side square to it (a box zone's, a band's), so a zone made from the box meets its neighbour or an element exactly; the label by the pointer says how far it has moved and to what (<kbd>Shift</kbd>: no snapping). A side snapped (or a plane) clips 1 mm past where it is, so the face it lies on stays drawn, until it is moved again (dragged without snapping, typed, or the box turned); views and saved files keep it. An arrow clicked without dragging asks how far to move its side out (less than 0: in), <kbd>Enter</kbd> to move it, or **Align to a face**: the face under the pointer is outlined, and a click puts the side onto it: a side arrow takes a vertical face, the box turning about its centre so that side runs along it (the turn that leaves the side facing it), a top or bottom arrow a level face's height; a sloped face gets a note, <kbd>Esc</kbd> leaves it; or **Fit to an element**: a click on an element puts the side where it ends along the arrow (its furthest point out, marked under the pointer; 1 mm past, as a side snapped) (Edit box on a box zone has both); the **Cuts** panel (**Cuts** on the rail, with how many there are; it opens by itself when a cut is made while no other panel is open) has a slider, **Flip**, the box's turn in degrees (anticlockwise seen from above), **Zoom to**, **Remove** and **Remove all**; **Remove cuts** in the top bar, beside what else is hidden, takes them all away from any panel |
| **Measure** | **Point to point** (corners within 12 px snap; shows the distance and ΔX ΔY ΔZ), **3-axis laser** (click a surface: its **length** and **width** on a floor, deck or footing, along the nearest long side of the clicked face and straight across from it, so skewed elements are measured along their own sides, and near a slanted end too the way goes along the long side, up to that end; a top that is a little rounded, as a road over a crest, is one face, measured along its surface; the top of a deck with overhangs is measured whole, over its web too, also when the web comes out under a kerb or a parapet (up to 1 m high and wide) or past a median, and only up to a wall of the same element that stands on it (a wall on its footing): what is up to 50 cm high (a step, a kerb) is gone past, and so is a parapet or an edge beam at the element's edge, up to 1 m high and wide: for the width of the web click its underside, or its side, where it is the **thickness**; an underside that is about level (within 15°, so not that of stairs) ends at the web that hangs from it, so under an overhang the **width** is the overhang's, and between two webs or walls what is clear between them; what is less deep than the slab is thick (a rib, a drop panel) is gone past, and so is what is at the element's edge and up to 1 m wide and deep (a fascia, an edge beam); **length** and **height** on a wall, the length up to a cross wall of the same element; each to the face's edge or to the first other element standing in the way, such as a wall on a footing, as a laser on the surface would, so an element isolated is measured edge to edge; to a cut that ends it sooner, which it then says; what is cast in the element is in nobody's way; its **thickness** through the element, as far as its bodies touch or go into each other (on a pier that is one element with its footing: both), up to a hollow; the **clear** distance straight out to the next surface), **Position** (survey coordinates East, North and elevation, or Revit's internal ones when the model has no shared coordinates). <kbd>Esc</kbd> drops a first point, then stops measuring |
| **Own parameters** (at the top of the details) | **+ Add** a parameter of your own: text, a number with a unit, yes/no, one of a list of values, or a date (a name a file already uses is refused, with "Status (own)" offered). A date is written the way you choose: a day as 2026-12-10, 10.12.2026 or 2026/12/10, or only a month and year as 2026-12, 12.2026 or 2026/12; it is typed any of these ways, or picked with the calendar button. Fill it in for the selected elements: Enter or leaving the field takes it, Esc puts it back; <kbd>Tab</kbd> goes on to the next parameter's field and <kbd>Shift</kbd>+<kbd>Tab</kbd> to the one before, past the small buttons between, which are for the mouse; <kbd>Ctrl</kbd>+<kbd>Z</kbd> in the field takes back what is typed there, and with nothing typed the last change (while sketching or in **Edit box** only a step of that, and nothing when it has none left; <kbd>Ctrl</kbd>+<kbd>Y</kbd> there a step on); with several selected, "varies" when they differ, a value typed goes on all of them, × clears them; a value not in a list can be added to it. **Manage**: rename (the filter, colours, Quantities, the zones' **Totals**, saved views and clash checks follow), change the unit, the list or how a date is written (taken as soon as it is chosen; to a month the days go, Undo brings them back), delete (it asks first). An own **Mass** or **Weight** with a unit of weight is what the element weighs, in Quantities and at once in its details too. Filter (rules, and dates later or earlier with >, <), search, Colour by (a list in its own order, dates from earliest to latest) and Quantities use them like any parameter. Each change has an **Undo**, which leaves alone what was given another value since (a new parameter that has values by then stays, too: undo those first, or delete it under Manage); Save file keeps them, by element. A newer version keeps the values of the elements still in it; a file added with a parameter of the same name renames the own one, to "Status (own)". **Import…** takes values from an Excel (.xlsx) or CSV table (or drop the file on the page): rows are matched by Element key, Unique ID / GlobalId, or, where a row has neither, Element ID when only one element has it (an ID more than one element has, as in two versions of a file open together, does not say which, unless the table has a **File** column with the file's name: such a row is left out, and the preview says which ID it was and, for a table, what to give it instead; of several rows for one element the last one's value is taken, and the preview says how many elements have rows that differ); the Quantities table of every element comes back to parts and areas too, and to each version of a file its own; a preview shows the rows matched and not, and each column goes into a new own parameter (its kind guessed) or an existing one, or is left out; a unit in a column's header, `Cover (mm)`, is turned into the parameter's, and a column whose unit can't be is left out; a CSV is read as UTF-8 or as Excel's plain CSV of Central Europe (Windows-1250), which the preview then says; empty cells leave values as they are; one Undo takes it all back. **Export to Excel** (in Manage) writes the parameters to a workbook, **with the values** of the elements or without, to use them in another model: **Import…** there shows each one as new, there already (a list gains the values it lacks), skipped (another kind there) or renamed (a file has the name), each with a tick, and the values to take or not; one Undo |
| Filter: **Set value…** | one value of an own parameter on every element the filter matches (the count on the button), or **Clear** it on them |
| Property row (hover, or tap on phones) | **Copy** the value, **Colour by** this parameter, **Filter on value**, **Add to Quantities** (a number as a column, its sum; anything else to Group by; already there: the table opens). An own parameter has them on its name (hover it, or tap it on a phone), so they never cover its field; with several selected whose values differ, Filter on value finds the elements that have one |
| **Explode** | From centre, Vertical or By category, 0–100 %, **Reset** |
| **Filter** | search, Category/Family/Type/Level/Material checkboxes, rules (equals, contains, >, ≥, has value …, combined with all/any), **Isolate / Ghost / Hide matching** (Ghost is Isolate with the cube pressed), a list of the matching elements. How many it finds, and of how many, is over the list and the same in the top bar: with zones the parts count in place of the elements that are cut ("2 of 4 elements and parts"; **Show Original**: the elements, **Both**: all of them), and areas count too |
| **Colour** | colour by any parameter, with a legend: each value, or a number range. What the viewer works out (**Volume (m³)**, **Area (m²)**, **Surface (m²)**, **Mass (kg)**) is written in the unit and decimals of Settings, what reads the same then in one row; a file's own text with a row of its own stays as the file writes it. Numbers go by size (1.25 m, 1.3 m, 10 m; 500 mm before 2 m), names and codes such as a Mark 1.9 and 1.10 as names do. A colour, a transparency and an unticked row stay with their elements when a unit or the decimals change, also in a view or a saved file opened where Settings are others. Click a colour in the legend to pick your own: **Palette** (72 print-ink colours, one click) or **Custom** (the browser's full colour picker, or a Hex or RGB code), and under both **Transparency** (0 to 90 %, as Revit's Surface Transparency): those elements are drawn see-through in their colour, and can still be clicked (the swatch shows it, half solid, half over a checkerboard); **Reset colours** goes back to the viewer's. Untick a legend row to hide those elements (with the cube pressed, to show them as ghosts) |
| **Quantities** | a take-off table along the bottom: elements grouped by any parameters (Category and Type to start), a **Count** and the totals of any parameters (**Sum**, Average, Min or Max), **+ Formula** columns such as `[Volume] * 2400`, **Every element** for one row per element (its files also have a **Unique ID** column, so a table filled in in Excel can come back with **Import…**; and **Element key** and **File** columns when Unique IDs don't tell the elements apart, as with two versions of a file open or a link placed twice). Counts the elements **Shown** (filter, hide and isolate apply) or **All**; with a zone or a zone's own parameter in the table, the parts of a cut element, with **Show Original** on too. Drag a Group by or a column (its chip, or its header in the table) to another place, or from Group by into Columns and back (a column then shows each group's value, or *varies*; a formula and **Count** stay columns); **Count** moves and is removed like any column, **+ Count** brings it back; <kbd>Ctrl</kbd>+<kbd>←</kbd> <kbd>→</kbd> move the chip focused; the sort stays on its column. Groups that are numbers go by size, as in the colour legend. Grouped by what the viewer works out, **Volume (m³)** say, a number is written as in its column (3.6 or 0.125, in the unit of Settings), and what is written the same is one row with one sum; its totals are worked out from the exact numbers. Click a header to sort (grouped by two or more, the groups of the first follow it too: by their total for numbers, by their first row for text, dates in time; the subtotals stay), a row to highlight and zoom to its elements, the row's buttons to isolate or hide them. **Excel** (.xlsx) and **CSV** download the table. Drag the top edge to resize |
| **Zones** | divide elements into Parts, as Revit's Parts: **+ Box** (the Box cut's size, once a Box cut is made), **+ Heights** (a band between two heights), **+ Split** (along a line picked by two points, every N m or at distances, `12; 24.5; 37`; or along an IFC 4.3 alignment axis, chosen from the list or clicked: every N m (metres, whatever the length unit is, or with a unit: `0.5 km`) on round stations between the elements it divides, or at stations typed as `1+260; 1+287.5`, cut square to the axis in plan, so a curved deck's pours come out as curved bands, each zone named by its stations, "1+260 – 1+280", the first and the last reaching past the elements) or **+ Sketch**: click a face of an element, then points on it (or click empty space to draw in the open, on the level of the grid: there the closed shapes drawn are the zones, dividing every element they cross). While sketching, a grid lies on the face along its own axes (the way its straight edges run; 10 m, 1 m or 10 cm by the zoom); a line snaps along or square to the face's edges, the lines drawn and those axes (within 3°, <kbd>Shift</kbd> only those), shown by a dashed guide and the angle by the pointer; a length typed and <kbd>Enter</kbd>, or a click the way to go, puts the next point at it (one that can't be read is said in red, until a right one is typed or <kbd>Esc</kbd> takes it back); **Rectangle** draws one by two corners (along the edge or line it starts on, else the face's axes) or its size typed (`3 × 2`); **Pick edge** adds a line along an edge of the face (a curved edge taken whole) or a line drawn, at the offset typed (into the face; from a line drawn, on the side pointed at; the offset kept for the next); **Pick line** lays a line of a drawing (a DWG or DXF added with **Files**, in the model's coordinates or moved there) on the plane, straight along its normal, so a plan drawing lands on a deck or a footing at any height: a closed one (a closed polyline, a circle) is a shape, so a zone, an open one divides the face as a line drawn does (an end short of an edge or line carried on to it), and **Every line on its layer** takes all the lines of that layer in its file at once, open or closed, joined end to end, those that come onto the face (a layer of pour joints, many short lines: the face divided into pours at one click); slivers (pieces narrower than 0.5 m on average and ten times as long, as a joint drawn twice a few cm apart leaves) show red, with **Join them** joining each to the piece it shares its longest side with (**Keep apart** undoes it; the sketch keeps the choice for Edit sketch); **Modify**: a line clicked shows its distance to the nearest parallel edge or line beside it, another typed and <kbd>Enter</kbd> or a drag moves it square to itself (its ends sliding along the lines next to it), a point dragged moves, <kbd>Delete</kbd> removes the line selected; <kbd>Ctrl</kbd>+<kbd>Z</kbd> and <kbd>Ctrl</kbd>+<kbd>Y</kbd> step back and on through the sketch; another tool chosen ends the line being drawn as it is; **×** on the card, or its button on the rail, ends the sketch, and they, **Measure** and **Areas** ask before a drawing with lines in it is lost (another card opened leaves the sketch on); **Snap to the grid** takes points to it; **Grid X** and **Y** set its spacing along the face's x and y (one alone: both ways; turning Snap on; empty: by the zoom again; kept for the next sketch), a spacing too fine for the zoom snapping without being drawn. **Finish** (a click, or <kbd>Enter</kbd> once <kbd>Tab</kbd> has gone to it) makes each piece a zone, its name and area labelled in the middle of the piece on the face drawn on (with that element where it is exploded, while its part there shows). The other zones are labelled too, on top of what is in them (the largest part in plan, a deck's piece over the piers under it; else the next shown). A label shows only while the place it stands on does: when a section box or a cut takes that away, the label goes to the next of the zone's parts whose place still shows, or is hidden when there is none, and comes back when the cut is moved, turned round or removed. Where labels would lie over one another, the zone higher in the list keeps its label, and zoomed in the others come back. **Labels on the faces** switches them off, and beside it **Area** (a sketched piece's: of the faces on the plane drawn on that are in the zone, so a shape drawn past the face counts only where there is one; another zone's Area values added up), **Length** (a sketched piece's: on a wall along it, level, else its longer side; another zone's: how far what is in it reaches along its line or axis, the longer way in a box's plan, or up between two heights) or **Volume** (what is in the zone added up) chooses what is under the name, kept in this browser. A closed shape (a rectangle, a line back to its first point) is a zone as drawn, also where it goes past the face's edges; the face outside it is a zone too where the shape cut into it, none when the shape lies beside it. Only the lines drawn divide: a line from corner to corner too, and what sticks out past the face's own edges (a skewed end, a chamfer, a foot) goes with the piece it is part of, so the pieces make up the whole element drawn on (zones saved before sketches kept their lines leave it apart, as before); any other element they divide is cut along the face's outer edges too, what is past them being in no zone. The order the lines are drawn in makes no difference; an end up to 2 mm short of a line or past it ends on it. A hole of the face that lies in one zone belongs to it; one on the border of two or more is divided too, so a pit's bottom and walls and a floor below are in the zones, not in none: a line that goes through the hole or stops at it is carried on across it (one that stops at it on both sides, in line, right through), and without such a line (one along the hole's side) the hole goes with the piece it has the longest border with; the m² of the face do not count the hole. Zones saved by an older version of the viewer stay as they were saved, a hole on their border in no zone, until **Edit sketch** and **Finish** draw them again. An element cut into separate bits (a U across one leg, a joint that steps at a shaft) has each bit in the zone it is in. **Edit box** by a box zone shows its box with the Box cut's arrows, in the zones' colour, cutting nothing away: a side dragged snaps as the Box cut's do (to a corner, a face or an edge square to it under the pointer, or another zone's side; <kbd>Shift</kbd>: freely), an arrow clicked asks how far to move its side, the round arrow or **Turn** turns it; **Finish** cuts again, the zone keeping its name, values and hidden parts (one **Undo**), <kbd>Ctrl</kbd>+<kbd>Z</kbd> and <kbd>Ctrl</kbd>+<kbd>Y</kbd> step back and on through its changes, <kbd>Esc</kbd> or **Cancel** leaves it as it was, and so does the card closed with **×** or its button on the rail, which asks first when the box, or the choice under **Cuts**, was changed; **Measure**, **Areas** and a file's **Pick points** take its place and ask the same first, any other card leaves it on (closed while the points of **+ Split** are picked, it ends that too). While a sketch is drawn the card shows only its commands, **Finish** and **Cancel** first (the + buttons and the form they open are at its top, above the list). **Edit sketch** by a sketched zone opens its drawing again on the face, Modify on, the card showing only that sketch's zones besides; **Finish** cuts again, each zone whose piece stays mostly the same (over half of each in the other) keeping its name, values and hidden parts, the others added or removed (one **Undo**); <kbd>Esc</kbd> or **Cancel** leaves the zones as they were, and <kbd>Ctrl</kbd>+<kbd>Z</kbd> after it opens the sketch again with the lines as you left them, as it does a new sketch left so with lines in it; **×** on the card, or its button on the rail, leaves them as they were too, and asks first when its lines, or the choice under **Cuts**, were changed, all of its lines deleted too. A zone's side less than 1 mm into an element, or past it, does not cut it: the element stays whole on its side (a side snapped or aligned onto a face lands a few micrometres off it, and would leave a part as thin as paper). New zones divide the selected elements, else those shown when some are hidden, else every element they cross (a sketch: the element drawn on; in the open, every element they cross). **Cuts**, a row in the form of **+ Box**, **+ Heights**, **+ Split** and **+ Sketch**, shows which of these it will be and lets you choose before the zones are made: **This element** (the one drawn on), **Selected**, **Shown** (when some are hidden) or **All**; in a sketch **+ Select more** makes clicks on the model add elements or take them off, the drawing staying as it is, until **Done**. A zone that crosses none of what it is to cut is said so in the note, however it is made or changed. **Edit sketch** has the row too, for all of its zones, and **Edit box**; **+ the selected** and **− the selected** on a zone's row change its elements later. **Clear all**, over the list, removes every zone after a question (one **Undo**). Rename (a colour and a transparency picked for it in **Colour** go with it, in saved views too; a zone removed takes them along, and has them again with **Undo**), reorder (the first wins where zones overlap), remove or show a zone, or see all that is in it added up and give it its own parameter values (**Values**); what is in the zone takes its values where it has none of its own, a part then its element's. A number in kg, t, m³, m² or m is all of the zone's, or the element's: each takes its share by volume (500 kg: 200 and 300), so it counts once in a total; a price, a percentage, a number without a unit and metres whose name says a size, such as Height or Cover, are the same on each; in a part's details its share of a number, the element's own or its type's, and its mass, says **(shared)**, or **(shared by area)** when the shape is not closed; a zone put back by **Undo** has its hidden parts hidden again; an element that is hidden (**Hide**, its tick in **Files** or in the colour legend) stays so when a zone cuts it, and a hidden part clicked in the filter's list comes back alone; **Show Parts / Original / Both**; each change has an **Undo**. Each zone's row says what is in it added up (its parts and the elements wholly in it), in the units of Settings: **Volume**, **Area** (the one the file gives: Revit's Area, an IFC's NetArea or the like; beams and columns have none), **Surface** (the whole outside of each shape, worked out; not the faces its solids have against each other, nor a part's cut faces) and **Mass** (the one the file gives, else volume × density, see Settings), with how many have none ("4 without"); **Totals** picks which, and others: own parameters and the file's numbers that add up (volumes, areas, masses, lengths such as Length or Perimeter; the choice kept in this browser). Those in a unit Settings do not have (kN, lb, ft³, ...) are added up in it, by the exact numbers and with the decimals of the file's texts: `12.5 kN`; under a name with units that can't be added up (kN and kg, or kN and a number without a unit), it says *in different units*, as Quantities by zone has no sum for it. **Values** has them all, and stays open beside what is selected while units, densities, zones and areas change, with the new ones in it; **Quantities by zone** opens the table grouped by zone with those columns, for its Excel export. **A page saved before December 31, 2026** keeps the viewer of its day, which skipped a sketch's or a station's cut near a cross-section of a corridor, a deck or a curved wall (two zones with a wrong m³, their sum right): make its zones again in the newest PB Viewer |
| **Areas** | click faces of elements to measure them, for formwork, paint, tiles or anything else. Each click takes the whole face (a round column's or a curved wall's whole side, and all of a top or an underside that is only slightly curved: a bridge deck, a road, a crossfall that changes along the way) and shows its m² first under the pointer; its openings are deducted and shown on their own, a wall's doors too, a curved wall's as well. Click it again to take it off. The card on the rail holds the types (Formwork and Paint to start with; add and rename your own, and pick each one's colour and transparency with the picker of **Colour**), each with how many and their total; the type picked is what clicks mark, and one face can have an area of each type (given a type its face has already, an area stays as it is, so nothing counts twice). **Not deducted: openings under** a size typed there (2.5 m², say) leaves smaller openings in the net area of that type's areas, each opening by its own whole size, also when a line divides it between two areas; empty, every opening is deducted. **Openings** are then those deducted and **Openings not deducted** the rest, so gross area less openings (and what elements cover) is always the net area. **Full face** or **Cut by elements** chooses what a click marks: all of the face (instead of parts of it marked before), or only the part of it up to the elements that stand against it or go through it (one room's part of a long wall, a slab's soffit between the beams); the label by the pointer shows both m² first. Walls, slabs, ceilings, columns, beams and the like of every open file cut, hidden or not; doors, windows, curtain panels, furniture, railings, pipes, ducts, equipment, rebar and terrain do not. An element made of several bodies cuts itself in the same way, whatever its category: a footing has no formwork under its own pier, and a place that is all covered marks nothing and says so. A niche, a groove or a slot in one body is not covered by it. An element cuts from as near as **up to** says (1 cm to start with, 5 m at most; a slit that narrow, 2 cm at most, between a partition and its slab is closed too). A beam's end or a column within the part, the part going on at both sides of it, is taken off too and shown on its own as **Covered by elements**, so **Openings** are always the face's real ones; one smaller than the type's limit stays in, as a small opening does (**Covered, not deducted**). A wall or a slab along a whole edge is not part of it. Where two faces lie in one plane, as the tops of two walls that cross, the area marked first keeps what they share; so it does where one lies on a zone's part of an element and the other on all of it. An area's details change it from one to the other, several at once too. A full face takes only the m² it marks itself, what it does not mark stays with the areas that have it: where another area divides the face in two, only the side clicked is marked, and the areas on the other side stay; a piece of it taken off in a zone stays off, and the other areas keep what they have in that zone (one that was not split at the zones is then); marked on a zone's part it takes only what others have in that zone. The note says what stays: *A1 is the full face; A2 keeps its piece in Zone 2*. A number that adds up on an area that keeps some of its m² is divided by m²: the full face gets the share of what it took, the area keeps the rest; one typed on a piece stays with that piece. With the piece put back (a click), or **Split at zones** switched off for the full face, it takes in what the others have there too. Any other area that comes over a part of one has the m² it marks as well, and that one keeps the rest, on all sides of it: a piece cut by lines made the full face (it is what its lines give it on all of the face, also behind a wall), a shape drawn across a wall with **Draw on the full face**, an area with a piece taken off made whole again. The note says what they keep: *Drew A3, Formwork: 6.00 m²; A1 keeps 54.40 m² and A2 38.00 m²*; one with nothing left is removed. So every m² counts once for a type. Cut by elements again, or its lines or shape moved, it gives them their m² back with their share; taken off, it goes with its numbers, and they have the m² back. So it is with every area that comes over a part of others: each number is divided by m² between them, and the total in Quantities stays. A full face that takes the place of other areas on it has the sum of their own numbers that add up (kg, t, m³, m², m: 60 kg and 40 kg become 100 kg), in the details and with a click alike, so the total in Quantities stays as it was; a number none of them had stays empty. With areas split at the zones each zone keeps what was typed for it. A text, a date, a price or a percentage stays that of the area that goes on; a new area made by a click has those of the biggest one, a shape those of the area it has most of (split at the zones, instead of areas on zones' parts: in each zone those of the biggest there). When a file is added, replaced, moved or taken out, the areas are cut again, and the card says which changed and by how much; one that something covers in the middle now, or that has a window there, goes on as what is left of it. When a newer version has an element somewhere else, its areas go along with it, their shapes and lines too, with the same m² and values, and whatever is done after that is as if the element had always been there; on an element that is longer now they stay where they were from the end that did not move (or that moved least), an area on its end goes with that end, and a line drawn up to the edge goes on to the edge, past an opening in its way too (or up to a wall: on to the wall, where that is farther away now). A shape drawn from one edge to another, a strip across a slab, goes on to the edge in the same way, also one with a pointed end, or one drawn as several shapes end to end, and so do shapes that keep two parts of the face apart there together: that meet at a corner of the slab, up to a strip, across a band along the edge, up to an opening, a line or a wall; one that has the same part on both its sides (at one edge only, in a corner, or at none) keeps its size, and so does one that is at the edge with a corner only. An opening that comes with it takes its m² off the areas it is in; one that cuts what is marked in two leaves it one area, with both pieces and all of its kg: a drawn shape, a piece between lines, and also the part of a face that is marked, when the opening goes from wall to wall or is as wide as the zone (a cut-out open to the edge too). A slot that goes right through the element and leaves it in two halves does the same: an area is one area on both halves (or on all three, with two slots), with its shapes, lines and kg, on a flat face and on a curved side, a round column's or a curved wall's, alike, level, upright or at an angle; a half that has an area of its own already is not counted twice; an element that was two halves from the start has an area for each half clicked, as before. On a Part of a curved wall a window that comes with a newer version and is as high as the zone does the same: the area has both sides of it (where the window was there from the start, a click marks one side). A click on a Part of a round side marks all of that side in the zone, also where the file draws it in halves with other points between them; the line between them is not in the **Perimeter**. In a file saved with an area on each half, each keeps its half and its kg. (Where that same version also bends a curved wall another way, look at its areas then: one half may not be marked.) On an element that is **turned** in the newer version they turn with it: a shape a metre from two edges is a metre from the same two edges, lines and strips run across it as they did, and an area on a side is on that side. How far it was turned is read from the order of its points in the file, so a square turned by 90° and a rectangle turned by 180° are right as well; when the newer file has them in another order and the element looks the same after several turns, the smallest one is taken. (So a square, or a rectangle, whose outline begins at another corner in the newer file, though it was not turned, is taken for a turned one: the m² are the same, a shape is at another corner. In files of our own export an element keeps its order.) An element may also be turned and changed in one and the same version, with an opening or a slot, or longer: the corners it still has say how it was turned. Where another turn does it as well and the order of the points does not say which (a square slab, turned by 90° and with a new opening), its areas are counted by the smallest turn, or as not turned where that fits, and the card names them: **Look at A1**, with **Select** and **OK**. Back to the previous version takes them back. Cutting by elements, shapes and lines are for flat faces and for slightly curved tops and undersides (up to 10° from level, 18 %), whose m² are measured on the slope: they divide such a top straight down, as seen in plan. A curved wall, a round column or a steeper curve is marked in full. A top with an edge in it (a deck with a crown) is a face on each side of the edge. In a file saved before 2026-12-30 each piece of a slightly curved top was a face of its own, and could count some m² twice: opened now, the first area there has the whole top, what was drawn on it stays as drawn, each m² counts once, and the card says which areas changed and by how much. On a face with much against it, or a very detailed element, the label waits until the pointer rests for a moment; a click never waits. **Draw a shape** marks only a piece of a flat face: click the face, then draw on it with the tools of a zone's sketch (a rectangle to begin with, its size typed or not; lines back to their first point; a drawing's closed line): what is inside each closed shape becomes an area, less the openings in it, and the rest of the face stays unmarked. Drawn on that face again, or with **Edit the shape** in its details, the shapes there can be moved, changed and added to. Every area there that you do not change stays, with its m² and its values, the rest of the face too when that was clicked: a new shape takes its m² from it, *Drew A3, Formwork: 1.00 m²; A2 keeps 95.00 m²*. A number that adds up goes with the m² that change hands: a new shape, or one made bigger, gets the share of what it takes, one made smaller gives a share to the rest, one only moved keeps its own, and with one taken away the rest gets all of it. What was taken off stays off (grey while drawing). The line before Finish and the note after it name only what changes (what a shape takes of an area marked in another way, on a zone's part or up to the elements, the note says after Finish). Where parts of the face become one, because a shape between them is gone, that one goes on as what most of it was, marked or not, and the note names an area that goes; two areas on a zone's part with only a shape between them are one then too, also when that shape is taken off, with the numbers of both: *A3 is part of A4 now*. On a face marked in full before any shape, the shape cuts its area. Where something hidden covers the spot clicked, the note has **Draw on the full face**: then the shape goes across it. **Cut with lines** (there, or in an area's details) draws on a flat area with the tools of a zone's sketch (lines, rectangles, edges at an offset, a drawing's lines): Finish makes each piece an area of its own, with its own m² and openings, the type and the own parameters of the one cut. A number that adds up (kg, t, m³, m², m) is shared by the pieces by their m² (100 kg on 100 m² cut into 60 and 40: 60 and 40 kg), so it counts once in a total; a text, a date, a price or a percentage is the same on each. With the lines moved later, each piece has the kg of the m² it gets; with none left, the whole area has all of them again. (Areas cut in a file saved before this keep the numbers they have: the whole one on each piece.) <kbd>Esc</kbd> or **Cancel** leaves the area as it was, and <kbd>Ctrl</kbd>+<kbd>Z</kbd> after it opens its lines again. The card closed with **×** or its button on the rail while drawing leaves the area as it was too, and asks first when lines drawn, changed or deleted would be lost. Take off a piece not wanted (click it, then Delete); Click faces marks it again, that piece only. **Edit the lines** on a piece opens its lines again: move them, add more, or remove them all for the whole face again. **Split at zones** (there once the model has zones) divides what is marked or drawn from then on where the zones do: one click on a face gives a piece for each zone it is in, and one for what is in none, each with its own m², openings and zone, so Quantities add up by pour. A window that a zone's border goes through is shared, and still counts by its whole size for a type's limit. The pieces follow the zones when those are changed, added or removed, curved faces are divided too, and a piece goes with its part (Hide, Isolate). The same switch in an area's details splits areas marked before, several at once, or makes them whole again (with the sum of the numbers typed on their pieces that add up, which the pieces have again when it is split again). A piece can be taken off alone (Delete, or a click) and put back with a click; what is set on the area before it is split shows on its pieces until they have a value of their own. An area is an item of its own: click it for its **Net area**, **Openings**, **Gross area**, **Perimeter**, the way it faces, its zone and its element, change its type, give it own parameters (its element's values are not repeated on it), hide or isolate it (it also goes with its element), and find it in Filter, Colour by and **Quantities**, which counts elements, areas or both. **Quantities of the areas** opens that table with a row for each type (and in it one for each zone, when areas are split at them). Undo and Ctrl+Z take changes back, **Save file** keeps the areas, and a newer version of a file keeps those whose faces are still there and lists the rest |
| **Copy filtered IDs** | comma-separated IDs for Revit's *Select by ID* (elements of linked models, IFC files and drawings are left out) |
| **Clashes** | elements that go into each other, come too close, or leave too little height between them. The card opens on a form: side **A** against side **B**, each a file (a linked model in it, or all files) with all its categories or those ticked, the elements selected, or what is shown now: your filter, without what you hid by hand, so what a newer version of a file brings is checked too (with **Isolate** on: those elements only); an element cut by zones is checked, whole, when the filter shows any of its parts. A new check made while a filter is on starts from what it shows, and says how many elements that is. The same file on both sides checks it in itself, for example for walls modelled twice. **Overlap deeper than** 10 mm is what it starts with: how far one element goes into the other, so what only touches is no clash. Something thinner than that is a clash when it is gone right through, or all in the other, and says “through 7 mm”, its thickness: a pipe through a steel web, a board modelled twice; a plate 6 mm into another's edge is none. **Nearer to each other than** finds what is too close, what touches or overlaps included; **Overlap**, **Touch** and **Gap** above the list say which are listed (touching is off to start with), and **Free height less than** measures straight up, for a bridge over a road or the terrain. What belongs in each other is left out unless you untick that: bars, which are always in concrete (they are checked against bars only), insulation on its pipe, and Revit Parts in the element they were made from (when the view exported shows both). **Leave out a type** takes every element of a type off the check, whatever its category (waterproofing, say); **Leave out** beside either element of a clash does the same from the list, for its type or that element only. Their clashes go off the list at once, and are back with their status and note when it is put back (**Edit**, then × beside it). **Check** runs it, in several threads, with its progress and **Stop**. The list is grouped by categories, types, element (in one file: each element with all of its clashes), level or status, the worst first; **Accept all** and **Leave out of the check** act on a whole group. Click a clash (then ↑ and ↓ for the others): its two elements turn orange and purple, the bigger one see-through, everything else a ghost, with a red line where they cross and a label with how deep; the camera goes there, and dragging turns the view about it. Click one of the two for its properties, measure, cut; **Leave clash** at the top, or Esc, brings the model back as it was, exploded too if it was (exploding it yourself ends the look at a clash). Each clash has a status and a note: **New**, **Active** (found before too), **Accepted** (you set it; it stays so) and **Resolved** (no longer found). The check keeps its name: run it again after a file is replaced or moved, and only what changed is new or resolved. The card says when a file was replaced, moved or added since, or is not in the scene. **Excel** writes the clashes listed, with the elements' IDs, levels and files and the point's coordinates. Undo and Ctrl+Z take changes back, a view keeps the clash looked at, and **Save file** keeps the checks and what they found |
| **Views** | **Save view** keeps what is shown now under a name: the camera, Explode, the filter, the cube, the grid, Colour by, hide and isolate, **Show Parts / Original / Both**, cuts and the section box, measurements, the selected element and the Quantities table. Without a name it is called by the next free number. Click a view to go back to it, in the colours it was saved with (those picked since are kept, and are back when the parameter is chosen again); **Update** replaces it with what is shown now; **Whole model** clears everything but the files and axes switched off, which stay off. **Save file** (also **Save** in the top bar) writes a copy of the page with the views in it, which opens as you leave it now: send that file and whoever opens it sees the same. Chrome and Edge ask where to save it (pick the same file to replace it); other browsers download it. What is changed while the file is being written is not in it, and the note says so. Views not saved in the file yet are lost when the page is closed: the browser asks first |
| **.glb** (top bar) | the 3D model as glTF binary, for Blender and other tools |

<a id="numbers"></a>**Numbers** are typed and written the same way everywhere: in every field, a filter rule, a formula and an
imported table (one reader and one writer, `viewer/src/units.js`). The same table is in the page: **Settings**, *How
to write numbers*.

| typed | read as |
|---|---|
| `1500` | 1500 |
| `1.5`, `1,5`, `1.500`, `1,500` | 1.5: a point or a comma is always the decimal sign |
| `.5`, `-3`, `+3` | 0.5, -3, 3 |
| `1 500`, `1'500` | 1500 where one number fits; refused where several do (distances, stations): *write 1500, or 1; 500* |
| `1.500,5`, `1,500.5`, `1.234.567` | refused: *two decimal signs, write 1500.5* |
| `12 37`, `12abc`, `1e3` | refused where one number fits |

What is refused changes nothing, and a note says how to write it. The viewer writes a point, whatever the
computer's region is, and does not set thousands apart, so what it writes can be typed or pasted back:

| kind | typed | written |
|---|---|---|
| Length | `2.5` in the unit of Settings, or `2500 mm`, `2.5 m` | `2.500 m`, `12500 mm`, with the decimals of Settings |
| Area | `2.5`, `2.5 m²`, `2500 cm2`; not below 0 | `1250.00 m²`, with the decimals of Settings |
| Volume, weight (filter rules, own parameters) | `8.5 m³`, `250 dm³`; `1500 kg`, `1.5 t` | `1250.5 m³`, `12500 kg`, with the decimals of Settings, zeros at the end dropped |
| Density | `2500`, `2500 kg/m³`, `2.5 t/m³`; 0 to 30000 kg/m³ | `2500 kg/m³`, up to 3 decimals |
| Angle | `12.5`, `12.5°`, `-30` | `12.5°`, up to 3 decimals |
| Station | `1+260`, `1+287.5`, `1260`, `1.26 km` | `1+260`, `1+287.5`, up to 3 decimals |
| Position | | `4812345.678`: metres, 3 decimals |
| Number of an own parameter | `12.5`, `12.5 m³`; another unit of its kind is turned into it: `1200 mm` in one in m is 1.2 | `12.5 m³`, as many decimals as it has |
| Date | `2026-12-10`, `10.12.2026`, `2026/12/10`; a month `2026-12`, `12.2026`, `2026/12`; not `10/12/2026` | in its parameter's format; one without a format `2026-12-10`, with the time `2026-12-10 16:40` |
| Count | | `1234 elements` |

Without a unit, stations and *every … m* along an alignment are in metres, whatever the length unit is. A File's own
texts are shown as the File writes them, and read with the exact number the File has beside them. The CSV of
Quantities alone has the region's decimal sign, or Excel would not open it right. Colours picked in the
legend before this, for a range or for a number the viewer works out, are found again under the rows' new names.

Numeric rules read the number at the start of a value, so `Volume > 8` matches "8.53 m³". The number
of a rule is written as every one typed (`≤ 1,5`, `> 1500`): one that is refused (`> 1.234,5`, `> 12 37`)
finds nothing, and the rule and the top bar say so, for a saved view or a clash check made before that rule too; *equals*
still finds that very text.
A rule that says its unit compares in it: `Length < 5 m` finds "4000 mm" too, and nothing in kg; without
one the numbers are compared as they are written. A number range in **Colour** over values in mm and
in m is in the unit most of them have, or in the one chosen in Settings once that kind is changed from its
default; its numbers get more decimals where two steps would read the same. Both read a file's text with the
exact number beside it, so "1,234 kg" is 1234 where the file says so. The rules, the legend, Quantities, the Zones'
totals, and the area and the mass a file gives take a space (a no-break or a thin one too) or an apostrophe between
the thousands.
*Equals* a number asks for that number, with a unit or without: `12` is "12.00 m²" but not the
marks "12A", "12/3" or "012"; `-5` is "−5" with a long minus too, and `0.0000004` a volume as small as that. Of what the viewer works out (**Volume (m³)**,
**Area (m²)**, **Surface (m²)**, **Mass (kg)**) it finds the exact number and the rounded one that is shown: a volume of 3.60042 m³ is `3.6` and `3.6 m³`,
and with one decimal in Settings one of 47.215 m³ is `47.2`; in another unit only with that unit typed (`3600 dm³`). So a rule with *equals* in a saved view can find others where Settings have other decimals. `0` is none at all, not one too small to show.
*Does not equal* leaves out the same ones; >, ≥, < and ≤ go by the exact number. Dates compare with a day, a month or a year (`< 2027`); a rule says
when what it is given is no date.

**Filter on value** adds the rule *parameter equals value*; a second value of the same
parameter replaces the first instead of matching nothing. A zone or a file unticked stays so when
it gets another name, in saved views too. Hide and isolate work on top of
the filter: an element shows when the filter shows it and it is not hidden by hand.

**Quantities** add up the exact values the exporter writes next to Revit's text (the text is
rounded: Area "86 m²" may be 86.37), so totals match Revit's schedules; files exported before
this change add up the text. A column of numbers shows the unit and the decimals of the
text, and at least two decimals when the text is rounded to whole numbers; a unit written two ways is one
(m³ and m3, m² and m2, ft³ and CF, lb and lbs: with both in a column it is m³, m², ft³, lb), but values with
different units in one column, mm beside m too, are not added up, nor worked out in a formula. Besides the file's
parameters there are **Volume (m³)**, **Area (m²)**, **Surface (m²)** and **Mass (kg)**, as a zone's totals have
them. **Volume (m³)** has as many decimals as its volumes, three at most: 3.6 and 12 are `3.6` and `12.0`, 8.525412
and 1.2 are `8.525` and `1.200`, 0.0004 is `0.000`. Tiny rounding errors of the computer's arithmetic, in a volume added
up or cut, are no decimals (3.5999999999999996 is `3.6`). Who needs more decimals chooses them for volumes in
**Settings**. The totals are worked out from the exact numbers, and the files keep the digits: an Excel cell holds the
exact number, only shown with the column's decimals, and the CSV has up to six decimals where a number has them (`8.525412`).
An element of several materials has a mass when its Revit export says how much there is of
each (the details show it beside the material), or its solids tell, or they weigh the same. Elements with no
value are not in a column's total: its chip says how many ("5 without"), and so does Excel. The
first Volume column is the file's own Volume, or, where some elements have no such parameter (an
IFC beside a Revit export), **Volume (m³)**, which every element has. A column that isn't a sum
says so in its header ("Volume (m³), average"); dates (a file's own text such as 12.2026 too),
categories, types and levels are never added up. Text columns show the value when a group
has one, else *varies*. Formula columns use `[Parameter]` names (any case), numbers,
`+ - * /` and brackets (the numbers without a unit); an element without one of the values is left out of that total.
The Excel file has the models, view, date (a newer version's own, after Replace) and which elements were counted above the table,
and keeps numbers as numbers, shown without thousands set apart; the CSV uses `;` and decimal commas where the computer's
region writes decimals with a comma, so Excel opens it in columns, and more decimals where
the table's would round a small number away. The columns and grouping
are remembered for each model in that browser.

### Speed

The viewer draws a frame only when something changes, so a model that is not moving costs
nothing. While the view moves on a slow computer it draws at a lower resolution, and parts
smaller than a pixel or two (bolts of a steel model seen whole) are left out until it stops.
All elements are drawn in a few batched draw calls (a 28,000-element steel hall: 2 instead of
28,000). Heavy meshes (rebar, swept railings, imported DWG) get lighter versions for drawing
far away (also parts repeated thousands of times): at most 5 mm, 5 cm or 50 cm from the real surface, used only where that is under a
pixel on screen. Clicking, snapping and measuring always use the full geometry, so measured
values never change. A spatial index makes clicks take a few milliseconds on any model.
The **Surface** of each element is worked out while nothing else is going on, once for a part
placed many times, so a zone round a whole big model or a Surface column in Quantities
does not wait for it. The table of Quantities and the colour legend are made once for one change: an own
value typed, a zone added, moved, changed, renamed or removed, the Undo of these, a density typed, and
**Show Parts / Original / Both**; and a zone renamed cuts no element again. On a made-up model of 20,000 boxes, all cut by a
zone, with Quantities, a colour and a search on, an own value, a density or a zone's new name takes about 0.3 s.
A formula with a parameter that none of the elements counted has is as quick as any other: on the 20,000
boxes 0.03 s, where the page stood still for half a minute before, each time Quantities was opened.
Ghosts are drawn from the same batches in a second pass, so they need no memory of their own,
and each file's .glb is kept gzipped (for Save file, Download .glb, Undo and Put back): a
282 MB IFC with Ghosts on went from 694 to 433 MB of page memory, and from 248 to 125 MB on the
graphics card. The versions a file had before are kept the same way, all of them: each takes what its .glb takes, and going back frees it again (a made-up model of 60,000 elements with 9.6 million triangles: 55 MB for each version, 165 MB for three before).

On the test bridge in software rendering (like a slow PC), orbiting went from 199 to 25 ms
a frame, with rebar from 579 to 43 ms.

`viewer/bench.mjs <file.html>` measures a file; `viewer/repack.mjs <old.html> <new.html>`
puts the model of an older export into the current viewer, with its saved views.

Measurements are in the length unit of Settings (metres at first; a position always in metres),
between the points as built: measuring an exploded model gives
the same numbers as before exploding. Positions use the project's shared (survey) coordinates when it has
them, as in Revit's survey point; ΔX ΔY ΔZ of a distance are along the project's axes, as Revit's dimensions are (the panel says so). Picking and measuring skip hidden,
ghosted and cut-away parts.

**Colour** gives every value its own colour: the 8 most common get the palette, which is
checked for colour-blind readers, and the others get generated colours (hues spread around
the colour wheel at three lightness levels, so neighbours in the legend differ). With many
values some look alike: click a colour in the legend to pick your own. The picker opens on
**Palette**: 72 colours in the style of printing inks (uncoated look), twelve ink families
(yellow, marigold, orange, warm red, rubine, rhodamine, purple, violet, reflex blue, process
blue, teal, green) in five shades each, plus warm and cool greys; point at one to see its
name, click to use it. They are the viewer's own colours made in OKLCH, not a licensed
colour library such as PANTONE. **Custom** opens the browser's full colour picker and takes
a Hex code (`#3a7bd5`, `3a7bd5`, `#37d`) or RGB as Revit's colour dialog shows it
(`58 123 213`, commas allowed). Under both tabs, **Transparency** (0 to 90 % in steps of 5, as
Revit's Surface Transparency) draws the value's elements see-through in its colour: what is behind
them shows, and they can still be clicked and measured; selected, they show as every selection
does. A value given only a transparency keeps the viewer's colour. Picked colours and
transparencies are remembered in the browser for every file (the same parameter and value get the
same colour) and kept in saved views; a zone renamed takes its own along, a file
replaced under another name too, and a zone removed leaves none to the next one of its name;
**Reset colours** forgets them. Past 250 values the least common
fold into grey "Other". Elements with no value are light grey. Material
colours each part of an element by its own material. A number range has up to 4 steps
with about as many elements in each, light for small numbers and dark for large, so one
very large element doesn't put everything else in the first step. Codes such as BOQ
positions "5.1.3" count as text. The palette follows the light or dark theme.

### Several files and IFC

Every page (an export, a saved page, PB Viewer) can add files to its scene. Filter, Colour,
Quantities, Explode, cuts, Measure and Views work across all of them; the Filter gets a **File**
facet and Colour a **File** button. Each file keeps its own category names: Revit categories
for our exports, IFC classes (IfcBeam, IfcWall …) for IFC.

**Where a file goes.** The first file sets the scene. Another goes by survey coordinates when it
and the scene both have them (an export's shared coordinates; an IFC's `IfcMapConversion`, or a
Revit IFC export made on shared coordinates), else by its own coordinates; Files says which, and
warns when only one side has survey coordinates. A file that is off can be moved by typed
metres (East / North / Height when placed by survey) and rotated by typed degrees
(anticlockwise seen from above, about the vertical through the file's centre), or by picking
points: one point on it and the same point on another file moves it; two points on it and the
same two on another file moves and rotates it, so the first points meet exactly and the line
between them runs the same way (the note says how far apart the second points end up, a check
that the right points were picked). The move and rotation are kept in Save file; going to a saved
view leaves the files where they are, and what was measured on one goes with it, in the views too.
The files of a saved page opened with Add file lie to each other as they did in that page, those moved
by hand too: the page goes by its survey coordinates, or by those of the first of its files that has them.
Measure reads in the first file's coordinates.

**IFC.** IFC2x3, IFC4 and IFC4.3 files open in the page itself, with no internet: the IFC engine
(web-ifc 0.0.81, MPL-2.0, about 1.4 MB packed) rides in every page and converts the file in the
background into the same kind of model as an export. Each element gets its IFC class as
category, its type, storey, materials, GlobalId (shown and copied as its ID) and every property
and quantity set, as `Pset_WallCommon.IsExternal`; values in millimetres, square or cubic units
are converted to metres, m² and m³ (and plane angles to degrees), one with a unit of its own from
that; other measures keep the file's unit, written after them ("30 MPa", "0.24 W/(m²·K)").
**Volume** is the IFC's own quantity (NetVolume, else GrossVolume, else one called just Volume; an
OpeningVolume is a property like any other); without one it is computed from the element's solids
and shown as "(computed)", and the **Volume source** field tells which. A solid with a crack, with
an end face left out or with faces wound the wrong way still has its volume; a terrain or a loose
surface has none, and counts as an element without. Geometry the IFC uses again (a mapped item) is
stored once; elements that share a shape and have openings each have it as their own openings leave it. Colours come from the IFC's surface styles.

**Round shapes in an IFC** (columns, piles, pipes, bars, round openings, curved walls) are drawn in
straight pieces, 60 for a circle, with their corners on it, and everything is worked out from that one
shape: the computed volume, the Surface, an Area on the side or round a hole, the Parts, and the mass from
the volume. So they fit together, and are within 0.2% of the exact ones (a round column 0.5 m in
radius and 4 m high: 3.136 m³, exactly 3.142); a sphere or a thin ring is up to 0.5% short, and the holes of elements with very many openings are, see below. An element whose IFC gives a volume keeps that one.
An arc of an outline gets 60 pieces too, however short it is (a rounded corner that is not given by its radius, see below). That makes a file with very many
of them heavier to open: 10,000 made-up bars, each with a shape of its own, take 3 s and 2 GB of memory on a PC instead of
1.5 s and 1 GB, 30,000 of them 7 s and 4.5 GB instead of 4 s and 1.8 GB. An element with more than 12 openings, round ones among them,
is cut in a second reading of the file, with 32 pieces for a circle, unless it is round itself: with 60 a slab with
dozens of round holes can take minutes. Its holes are 0.6% too small; its volume is that much too large only as far as it is
holes (a slab with holes in a tenth of it: 0.07%). A hollow round wall with round openings across it takes the engine some 0.3 s each.

**Steel sections in an IFC** that are given by their sizes (`IfcIShapeProfileDef`, with one flange wider too, and the L, U, T, C and Z ones),
and rounded rectangles, get their outline from those sizes: the fillets at the web, the rounded edges, and sloped flanges
(thickness halfway between the edge and the web's middle, a U's at half its width, as the steel tables have it). A fillet is
drawn in 6 pieces a quarter round, placed so that its area is the exact one. So the volume of a bar is its length times the area
in the steel tables (HEA 300: 112.5 cm², L 100 x 10: 19.15 cm²), and the drawn shape, Surface, Areas, Parts, Mass and Quantities all
come from the same outline. web-ifc alone draws a fillet as a straight line, with twice its steel (an HEA 300 has 7% too much then), and leaves out slopes and
rounded corners. A section whose radii do not fit into it stays as web-ifc draws it, so do those of a tapered shape when its two ends don't have as many corners and curves, and one that the IFC gives as an outline or
as faces is what the file says.

**Elements without a shape.** When no shape can be made of what the file has of an element, it is left out: not drawn and not counted, and
**Files** says so under the file: how many there are, and which, by class and name (the first 200; hold the pointer on a name for its GlobalId).
"Only lines in the file" is one that has an axis and no body. Openings, rooms, notes, grids, alignments, and roofs, stairs or assemblies
that are made of parts (the parts are drawn) are not counted there.

**Elements that miss a part of their shape.** An element can have several bodies in the file. When one of them can't be made, the others are drawn and counted, and
**Files** says how many such elements there are, and which. The volume and Surface worked out from the shape are too small then, by what is missing; a volume the file
itself gives is right. A body that an opening or a clipping takes away is not missing. A mirrored section (`IfcMirroredProfileDef`), which web-ifc
does not know, is made from its parent, turned over about its upright axis.

**Openings and cuts that could not be made.** The same for an opening of an element, or a body or half space that the file takes off it (`DIFFERENCE`), of which
no shape can be made, or one that holds nothing as it is flat: nothing is taken off, and **Files** says how many elements have one, and which. The volume worked out from the shape is
too large then, by what should have been taken off; a volume the file itself gives is right. An opening that lies beside its element is not among them.

**More than one shape of an element.** Beside its body (`Body`) an element can have the room to keep free around it (`Clearance`) or a simpler spare body
(`Body-FallBack`) in the file. Only the body is drawn and counted. The spare body is taken when there is no other, or when no solid
can be made of the body; the volume is then that of the spare one, and Files does not say so. The same holds for an opening. An element with a clearance and no body at all keeps that as its shape.

**Pages saved before December 28, 2026** have round IFC shapes in 11 pieces: 5% too little volume where the file gives none,
too little surface, and an Area on the side of a round column is one strip of it only. **Those saved before December 29, 2026** have
steel sections without their true fillets, one set of openings for all elements that share a shape, and no word about elements without
a shape, or with a part of it missing. **Those saved before December 30, 2026** may count a clearance or a spare body with the element, and have no word about openings and cuts that could not be made. Opening them in a newer viewer does not change their numbers, and a saved page has the IFC engine of its day in it: add the IFC again in the newest PB Viewer.

**Alignments (IFC 4.3).** An `IfcAlignment` is drawn as its axis over the model, with a tick and
the station (`3+800`) every 5 to 5,000 m, chosen by its length so it gets some ten to forty marks;
the start shows the alignment's name and both ends their exact stations. Labels that would
cover another are left out until you zoom in. The axis is worked out from the alignment's design
parameters, not from web-ifc's drawing of it: lines, circular arcs and transition curves
(clothoid, Bloss, cosine, sine, Helmert; others as a clothoid) in plan, each from its own start
point and direction, and constant gradients, parabolic and circular arcs in height. On
buildingSMART's IFC 4.3 samples each segment ends within 10⁻⁸ m of where the next one says it
starts. The station at the start comes from a station referent (`IfcReferent` with
`Pset_Stationing.Station`), less how far along it is; else 0+000. In the **Tree** each alignment
is a row under its file, with its first and last station: untick it to hide it, click it to zoom
to it. Saved views keep it hidden.

A 600 MB IFC (40,000 elements, 4.9 M triangles) took about 16 s on a PC, peaking at about
1.4 GB of browser memory; phones have far less, so a phone asks first before opening an IFC over
100 MB. Better: open it on a PC and **Save file**: the saved page holds the converted model, opens
quickly anywhere, and needs no IFC.

**Drawings (.dwg, .dxf).** AutoCAD and Civil 3D drawings open in the page too, with no internet:
the drawing engine (acad-ts 3.10, MIT, a TypeScript port of ACadSharp; about 0.4 MB packed) rides
in every page and reads model space into the same kind of model. Each entity is an element: its
**layer** is the category, its kind (Line, Polyline, 3D face, Block …) the type, its handle the
ID; a block insert is one element named by its block, with its attributes. Lines, arcs, circles,
ellipses, splines, 2D polylines at their elevation and 3D polylines are drawn as lines (arcs, circles, ellipses, a polyline's bulges, Civil 3D's arcs and splines to within 1 mm of the curve,
whatever their radius or size, their Length the curve's own; one of a radius beyond all measure, or
hundreds of thousands of large ones in one drawing, get coarser and Files says so; a spline kept only by its fit points is
the smooth curve through them, worked out as CAD programs do), points as
points, polyface and polygon meshes, 3D faces and meshes as faces, in their colours (ByLayer and
ByBlock worked out; AutoCAD's colour 7 dark on the light theme and light on the dark one). Lines
and points are clicked a few pixels off too, hidden, ghosted and coloured like any element, and
Measure snaps to their ends (an arc's or a spline's, not the points along it). **A drawing in a file saved before the repair of December 28, 2026** keeps
its splines as they were (one of 300 m radius up to 11 cm beside its curve), until the drawing is added again; zones cut along one too: draw them again. Elements on layers switched off or frozen start hidden (**Show all**
shows them). The **Tree** goes file, layer, element. Civil 3D objects come as the shapes Civil 3D
saved with them (proxy graphics), one element per object and per layer its parts are on (a
surface's triangles, its border), however many shapes one has (a corridor can have tens of
thousands); their annotation (section and profile views, bands, labels,
tables) is left out. A surface saved with a style that shows only contours comes as its
contours, and Files says so: give it a style that shows triangles in Civil 3D and save again.
A drawing saved with `PROXYGRAPHICS` off holds no shapes of them, only a box where each is, or its
name at 0,0: the boxes are drawn, the names are not, and Files says to enter 1 for it in Civil 3D
and save again. The few elements of a drawing that lie far away from all the others (a point left
kilometres off: over three times as far out as any of the rest; or a block that reaches as far down
or up, over a kilometre, also where it lies round the middle of the drawing) do not count for the view it
opens on, **Fit model** or the grid, nor for Explode, the heights **+ Heights** offers and the middle the drawing turns about; Files says how many and how far, and a zoom to one goes there.
Text and hatches are left out for now. Under the file's row in **Files**: the drawing's units
(a drawing without units is read in metres, with a choice of others while the page is open),
what was left out (with what was damaged and could not be read), the notes, and **Its coordinates
are survey coordinates**: ticked to begin with when the drawing has a geolocation (on the grid,
or a local one with its point and north on it) or lies more than 10 km from the origin (a state
grid), so it lands with the Revit model's shared coordinates; untick it for a drawing in its own
local coordinates. A newer version of a drawing without units is read in the units chosen here. 3D solids (3DSOLID, REGION, BODY) come as their faces, read from the ACIS data the
drawing keeps by a reader of our own (`src/dwg/acis.js`, `acismesh.js`): flat faces, cylinders
and cones, spheres, tori, and spline faces, to within 1 mm. A spline face is kept as a B-spline,
or by how it was made: a loft ("skin"), a sweep, a ruled, net or offset surface, a blend. Beside
that, ACIS keeps a B-spline near the face and how near it is (0.3 mm, say). Whatever its kind, it
is drawn from that one when it is certain that it belongs to the face: there is just one, whole,
and the face's own edges lie on it, as near as the face and the edge (one where two surfaces cross is
approximated itself) say they are, and 1 mm. Else (ACIS may leave it out) the face is left out and counted as
"3D solid face, spline of another kind". A face that is a B-spline itself ("exact") may go all the way round too, with no edge
where it meets itself: a pier's side. A face of either kind may end in a point, as a cone does (a loft to a point), when the solid has a corner
there; else it is left out and counted. The faces of a solid meet edge to edge, so a closed solid has a
volume: the element's `volume_m3` (computed, as an IFC element's), for Filter, Quantities and
Zone totals, worked out from the faces themselves rather than their triangles. A volume is never
guessed: a solid with a face that could not be read, or so thin that the 0.3 mm of its lofted faces
may be more than 0.1% of it, or with an exact spline face that lies so far beside its own edges, or that can't be split finely
enough for its volume to be right to 0.1%, has none. Its details then say *none: a face of its solid could not be read for
certain*, Files says how many such elements there are, and **Volume source** in Filter finds them.
One with a face left out has no **Surface** either, nor have its parts, for the same reason: Files counts those
too, and **Surface source** in Filter finds them; one whose faces are all drawn has its Surface, also
when its volume is not certain. A drawing in a file saved by an older version keeps the lines, volumes and
surfaces it had until the drawing is added again (**Replace with a newer version**, or + Add).
A region has none either. Revit writes its solids into a DWG as polyface meshes
unless its DWG export is set to ACIS solids: such meshes, and blocks of them, have a volume too when they
close.
**Property sets** (those Civil 3D gives a corridor's solids, Extract Corridor Solids; AutoCAD
Architecture's; your own) are an element's parameters, a group for each set, so its volumes add up
by code, side or region in Quantities. They are read from a .dwg of AutoCAD 2007 or later, not
from a .dxf. Autodesk does not document how they are kept (`src/dwg/propsets.js`), so a set is
taken only when all of it comes out to the last bit and fits its definition; one that does not is
left out, and Files says which.

### PB Viewer, the app

**https://pomadaboy.github.io/pb-viewer** is the same page with no model: it starts with
**Open files** (or drop files on it). Nothing is uploaded; the files are read on the device.
After the first visit it opens with no internet, and the browser can install it as an app.
**Download offline copy** on its start screen saves it as one .html file that does the same
from a disk, a USB stick or an email. Opened with internet, such a copy asks the site for the
name of its newest build; when the site has a newer one, the start screen offers it ("A newer
PB Viewer is out: save the new copy over this file"). Only the site's page is read; nothing is
sent. **Save file** on a page that started empty writes a page
with its files in it, which opens straight into the scene; it proposes the scene's name, never that of the
copy of PB Viewer it is made in. With internet, every page asks Google Fonts for its typefaces once it is
open; a network that holds that up holds up nothing else, and without them the computer's own are used. What comes next:
[ROADMAP.md](ROADMAP.md).

## Build

Needs Node.js and the .NET SDK (8 or newer). From this folder:

```powershell
.\build.ps1          # viewer template + both DLLs, copied to the button's bin\
.\build.ps1 -Test    # also all tests
```

`viewer/build.mjs` also writes PB Viewer to `viewer/dist/pb-viewer/` (not kept in this
repository): `index.html` (the page with `<!--pb-models-here-->` where a saved copy's models
go, plus a manifest link and the offline worker, marked `data-app` so the offline copy can
leave them out), `manifest.webmanifest`, `sw.js` (the offline worker: the page comes from the
network whenever there is one, so a new build shows on the first visit after it, and from the
worker's cache, named after the page's and the worker's hash, only with no network),
`version.json` (`{"build": "…"}`, the same name as the page's `<meta name="pb-viewer-build">`,
which offline copies keep and compare), the icons from `viewer/app/`, and `THIRD-PARTY-NOTICES.txt`
(the libraries' licences; earcut's, the copy of Mapbox's polygon cutter inside three.js, kept in
`viewer/licences/`, and in the page too).
The embedded gzip has a fixed OS byte, so a build is the same bytes on Windows and Linux.
Every page, Revit exports and offline copies included, carries the tab icon (`viewer/app/icon.svg`)
inside it as a data URL, so it shows wherever the file goes. A release copies that folder into the `pb-viewer` repository, whose GitHub Pages serve it.

The button loads the DLL from its bytes (`Assembly.Load(File.ReadAllBytes(...))`), so it
is never locked and can be rebuilt while Revit is open. The next click uses the new DLL.
RevitAPI.dll is never shipped: it comes from the reference-only
`Nice3point.Revit.Api.RevitAPI` packages. The DLL has no third-party runtime dependencies.

### Tests

In `viewer`: `npm test` for all of them, `npm test -- test/units.test.mjs test/zones-page.test.mjs` for some
(`dotnet test` first: it makes the pages some of them open). `test/run.mjs` runs the page tests (Playwright) one file
after another in one browser, and the others beside them, four files at a time. A test may take 1 minute and a file 10; at the first that
hangs the run stops.
What each file wrote is in `tests/out/run/`.

`npm run test:areas` is the long run of the random tests of Areas: about 4 minutes, four processes at a time, no browser.
`docs/agents/viewer-ticket.md` says when it is needed.

Every test browser starts through `launch()` in `viewer/test/browser.mjs`, also for a script of your own and `bench.mjs`:
one at a time on the whole PC (a second run waits), drawn by the graphics card, and closed when its test fails, hangs or is
killed (`browser-guard.mjs` stops a page left in a loop). In software (`PB_SOFTWARE=1`, for a PC with no graphics card)
one browser takes about 14 processor cores while the view moves, on the card 0.2. No videos or traces are recorded.

- `tests/RevitThreeExport.Tests` (xUnit): JSON escaping (Serbian letters, m³, control
  characters, lone surrogates), GLB layout, materials, axes, recentring, index types,
  gzip + base64 round trip, HTML streaming, shared vertices of flat facets, element origins
  and turned elements, shared meshes, how much of an element is of each material (its layers, paint,
  what has none), which volume a bar has and which any other element, and a box 20 km out that keeps its 1234.5 × 16 mm to the micrometre. Writes `tests/out/` (cube, synthetic model, a 28,000-element steel hall
  `stress.html`, `far.html`, and `turned.html` with skewed elements for the section box).
- `viewer/test/glb.test.mjs`: the Khronos glTF validator and three's GLTFLoader on those files.
- `viewer/test/logic.test.mjs`: filter operators (Zone as a facet, a rule and in the search), number parsing (thousands set apart
  by a space, a no-break or a thin one too, or by an apostrophe), `equals` with a very small volume and with a long minus, explode offsets, colour
  schemes (values, generated colours, Other past 250, ranges, codes), the palette and typed
  Hex / RGB codes, Transparency (whole percents to 90 %, the swatch), cut and measure geometry (handle drag, clipping
  side, Revit axes, the turned section box and how far to turn it; a side dragged put where
  snapping says, moved by a distance typed out or in, zones' sides square to an arrow); the laser's
  face and which way it goes: tops a little rounded, whatever their triangles, slanted, pointed and
  round ends, wings, slots, steps, lanes with other corners, a painted line, tens of thousands of triangles.
- `viewer/test/legend.test.mjs`: the colour legend's rows (`src/colour.js`): what the viewer works out in the unit and
  decimals of Settings, one row for what reads the same, numbers by size (in Quantities' groups too), a range as a column of Quantities, more decimals
  where two steps would read the same, thousands set apart; what was picked for a row found again in other units.
- `viewer/test/legend-page.test.mjs` (Playwright): the same in the page: the legend at once in a unit chosen; a
  colour, a transparency and an unticked row kept by their elements then, in a view and in a saved file opened
  with other Settings; colours picked before the legend had units found again.
- `viewer/test/look.test.mjs`: the Look (`src/look.js`, words in `CONTEXT.md`): the Look order
  (Hide, a File switched off and Hide matching win over everything Left out), the filter's
  Isolate, Isolate by hand, unticked legend rows and missing colour values as Hidden or Ghosts,
  Undo (50 steps; a File switched off or on, by Isolate too), Show all, the visibility bar's counts, saved views' indexes, removing a File and putting it back;
  what it draws: colour by parameter per mesh (and how solid, with a Transparency), Highlighted (only what changes is drawn again),
  a Ghost never Highlighted; a hidden element's Parts hidden with it, one of them shown again alone;
  a clash looked at: its two elements in their colours whatever hid them, their Parts too, the rest
  as Ghosts, Areas out of the way.
- `viewer/test/keys.test.mjs`: Element keys (UniqueId, linked elements, GlobalId, no ID, IDs
  met again, the same model in two files, keys kept by a newer version), alignment axis keys.
- `viewer/test/frames.test.mjs`: where things are (`src/frames.js`, words in `CONTEXT.md`): a
  file placed in the scene, a point in the scene file's own and survey coordinates and in a
  move's coordinates, Drawn and As built, an element's node at its explode offset in a turned
  file, and the laser's as-built pass putting every node back where it is drawn.
- `viewer/test/clickmode.test.mjs`: Click modes (`src/clickmode.js`, words in `CONTEXT.md`):
  one at a time, starting one ends the other, the pointer and Escape going to the one that is
  on, and Select back when it ends.
- `viewer/test/selection.test.mjs`: the Selection (`src/selection.js`, words in `CONTEXT.md`):
  a click selects one, Ctrl+click adds or takes out, Shift+click takes out, a click on nothing
  clears (with Ctrl or Shift held it keeps), the one picked last is current, where each was
  clicked, and a View's list.
- `viewer/test/ownparams.test.mjs`: Own parameters (`src/ownparams.js`, words in `CONTEXT.md`):
  each kind typed or imported and shown (numbers with a decimal comma or another unit of the kind, yes/no in
  several words, list values in the list's spelling, dates typed any of six ways or as a
  spreadsheet's day number, a day or only a month by the parameter's format, shown in it; the
  format changed, to a month dropping the days and back only with no values), names (unique without case, never a file's, a free one
  suggested), values by Element key and the rows the viewer reads, Undo of every change back
  to the start, and Save file's block (only the elements in the scene; a damaged one); read like
  any parameter by Filter (dates later and earlier), search, Colour by (a list's order, dates as a
  range) and Quantities; a rename followed in a filter, colours and a Quantities table.
- `viewer/test/zones.test.mjs`: Zones (`src/zones.js`): a turned box, a band between heights,
  segments along a line and a sketch's piece (an endless prism, a shape drawn inside it left out)
  as planes; split every N m or at distances, the ends open; which Zones
  an Element needs (out, wholly in, crossing; the first wins; a Zone's own Elements; a side
  less than 1 mm into it, or past it, cutting nothing); the list
  with names, renames, moves, removal, one Undo each, saved and read (damaged sketches skipped);
  what a Part carries (its Zone, its share of the volume, the numbers that add up shared in their
  own decimals; an own number of its Element: kg and m³ shared, a price, a percentage and a cover whole); a sketch drawn again (a piece over half where a Zone was, and over half of it,
  keeping it, its name, place and Elements; a piece cut in halves none; new ones after the
  sketch's, or where it was; one Undo; the lines and the Element drawn on saved, damaged lines
  left out, the lines without an Element drawn in the open); whether a solid reaches into a Zone
  (a beam through a shape's prism with no corner in it; beside it, touching its end, under a
  band: no; by its box at once); each Zone's totals (the exporter's volumes, the
  parameter Volume not added again, areas in cm² and m², lengths in mm and m and masses in t and
  kg added up in SI, a width left out, a name with an area here and a length there said to be in
  different units, nothing for what is in no Zone; kN, lb and ft³ in their own unit, the total and the
  decimals the same as in Quantities).
- `viewer/test/stations.test.mjs`: the split along an alignment axis (`src/stations.js`) on the
  test file's axis made as the IFC import makes it (points kept to 0.1 mm): the way it runs, from
  its points alone, exact along the straight and the arc (within 2 mrad on the clothoid), so a cut
  on the arc goes through its centre; a point's station and offset; where Elements lie along it;
  stations named and typed; round stations between the Elements or stations typed, the ends
  open, as wide as the Elements; bands side by side with no gap or overlap, nothing past their
  width; on a tight curve no wider than its radius; a slab on the arc cut into Parts between
  their stations that add up; in the list named by their stations (another of that name gets
  (2)), one Undo, saved and read, damaged ones skipped.
- `viewer/test/sketch.test.mjs`: lines drawn on a face (`src/sketch.js`): the plane (level u, a
  wall along and up, a floor x and north); the clicked face from an Element's triangles, its
  outline whole across cracks and T-junctions under 2 mm, another patch in the plane left out;
  lines across, short ends carried on to the edge or to another line, a point within 2 mm met as
  it is, closed shapes (a piece with a hole), lines that divide nothing; a drawing's stretches
  joined into lines (in any order, a ring closed, one drawn twice once, three meeting stopping
  them, ends a hair apart one); a face's own hole kept in
  the piece around it; convex parts tiling an L and a ring; a slab and a wall end cut straight
  through, the Parts each their piece times the thickness; cut only where the pieces' edges
  cross (the same Parts as cell by cell), a slab 1 cm wider at its foot not shaved and 20 cm
  wider kept apart when the face's edges are not known, a big face with a curved edge bent in
  (hundreds of cells) cut in moments. The face's own edges (on no line drawn nor where one is
  carried on; a line along an edge counting as drawn; a hole's edges drawn) do not cut: the slab
  20 cm wider at its foot divided whole, the wedge with its piece, and kept apart when that
  piece is in no Zone. A piece's length: along a wall, level; else the longer side of the
  smallest rectangle around it (turned 30°, a 3-4-5 triangle). A closed shape a piece as drawn,
  past the face too (over its corner: all of the rectangle and the face less the corner; beside
  it or round all of it: the shape only; along its edge; over the face's own hole, taking it in);
  a line across a shape past the face dividing it, one short carried on to its edges (past the
  face's edge inside it), one off both nothing; in the open (no face) only shapes, lines across
  dividing them, a shape in a shape its own piece, the grid round the pointer; a shape over the
  corner of a slab with a foot: the corner and its wedge in the shape's Zone, no rest.
  The drawing aids: the face's axes the way its straight edges run most (a turned slab, edges in
  pieces, a curve in chords, the longest edge's way exactly), the grid kept to the face (an L, a
  hole, turned, near a point, every tenth line major, too many none; at a spacing typed, 2.5 m
  across x and 2 m across y, snapping to its points, turned too), a way snapped within 3° or
  with Shift, where a guide meets a segment or leaves the face, rectangles along given axes; an
  edge picked whole (a curve's chords to its corners, a round hole all round, a 30° bend a
  corner), a line moved square to itself (each corner a miter, an arc's chords 2 m in), a line
  kept to the face (its ends off it taken back to the edge); a stretch's distance to the nearest
  parallel edge or line beside it (signed by side, a hair off parallel still counting, 2° not),
  a stretch moved square to itself (a rectangle's sides lengthening, a bent line's middle, a
  slanted neighbour), a stretch deleted (an open line in two, a closed one opened); where a
  piece's label goes (a rectangle's middle either way round, inside an L's long arm, in a ring's
  band, not its hole); how much of a piece lies in another (crossing, either way round, a hole
  left out, apart none).
- `viewer/test/split.test.mjs`: the cut behind Zones and Parts (`src/split.js`): boxes, an L
  cut along its step, a ring (a cut face with a hole), a turned smooth cylinder; planes through
  vertices and along faces (no slivers); cracks and T-junctions under 2 mm as in Revit's
  triangles; mirrored instances; clip by a box; divide by Zones in order, the rest one piece,
  tiny pieces to their neighbour; closed pieces whose volumes add up to the whole; walls (a
  sketch piece's edges) crossing a solid only where they are, cutting along their plane until
  none crosses, a wall from corner to corner crossing also where the face's triangles meet along
  it (none crossing it), touching from one side no crossing, a wedge under 3 cm past one not cut
  off (one that goes on behind a cross-section is: `crosssections.test.mjs`), an edge two pieces share taken once, a piece's Zone told by a point clear of every wall,
  one past a face's own edge by the part of it on the face.
- `viewer/test/crosssections.test.mjs`: Zones cut 0 to 50 mm from a cross-section of the solid, along an axis and
  sketched: solids with one every 0.1 to 5 m, straight, curved in plan or in height, skew to the cut and with cracks
  along them, each Zone's m³ against the section times the length; a joint with corners within 2 mm of the cut; sides a
  little further out than the face drawn on, straight, curved and round an inner corner, not shaved, nor for another bit close in front.
  `crosssections-page.test.mjs`: the same slab in the page, saved, replaced and undone.
- `viewer/test/partscene.test.mjs`: Parts in Node (`src/partscene.js`): a wall with skewed ends
  away from the origin, a sketch's line up its front: the Parts the whole wall, each end with its
  piece; kept without the sketch's lines, the ends apart as before; the outside of an element of
  several meshes, in cm, turned and mirrored, worked out once for one that many have.
- `viewer/test/zones-page.test.mjs` (Playwright): Ctrl+Z beside Hide (each in its order, a Zone put
  back with its hidden Parts); + Box and Edit box with what they cut chosen there, Edit box's own
  Ctrl+Z and Ctrl+Y; a zone that crosses nothing said (+ Heights, + Split, a sketch edited, its
  row); the labels' Length along a line turned in plan, their Area for a shape past its face; an
  element hidden, by hand or by its legend row, still hidden when a new zone cuts it.
  A pit on the border of two zones: the row, the label, Quantities by zone and the parts one by one the same
  m³; a longer slab in a newer version, Undo, Save file; a file as an older version saved it, the pit in
  no zone until Edit sketch and Finish.
- `viewer/test/zonesuse-page.test.mjs` (Playwright): zones with the rest of the page: Quantities by zone
  the same with the parts, the original elements and both shown, own numbers of a zone too; a clash
  check of what the filter shows by zone or by a part's value; an unticked legend row and an unticked zone
  in the filter while zones are renamed, moved, removed and brought back; an element beside its own part.
- `viewer/test/cutlabels-page.test.mjs` (Playwright): the zones' labels and the cuts: a section box's sides
  moved and the box turned, a cut moved and flipped, either exactly on the face a label stands on, exploded,
  a sketch's pieces, a sloping top, a slab beside its upstand and one with a notch; the label on the zone's
  next part, and a hidden one keeping no other away.
- `viewer/test/undo-page.test.mjs` (Playwright): files in the one Undo history, hidden parts and areas back
  with their file, a new own parameter with values since, the keys after a tick or a slider, a sketch
  not lost by the way, a comma in the fields for moves and turns; a file's tick in the Tree and Isolate on
  a file that is off as steps, Ctrl+Shift+Z doing nothing outside a sketch and Edit box, Edit sketch left
  with Esc open again with its lines; Ctrl+Z in an own parameter's field while a sketch is drawn and in
  Edit box.
- `viewer/test/versions-page.test.mjs` (Playwright): a file replaced up to three times with an area, a zone, own values,
  Hide, Isolate and the eye between: Ctrl+Z takes back each in its order, Back to the previous version one at a time,
  a file taken out and put back in between, what only one version has hidden there again, more steps of Hide than are kept.
- `viewer/test/undosteps-page.test.mjs` (Playwright): more steps of it: the eye in Files, an alignment's tick, the
  files and alignments a view switches (none of them when a saved page opens); a new sketch, Edit sketch and an
  area's lines or shapes left with Esc or Cancel, open again, also on a file moved since; Ctrl+Y in an own
  parameter's field; the Tree's tick of a file isolated away.
- `viewer/test/savefile-page.test.mjs` (Playwright): Save file: a copy of a copy, what is changed while it is
  written, saving while the zones are being cut, what files are called, views without a name, a
  view's colours, a saved page opened inside another. (`boxes-page.mjs`: the page on boxes of known
  volume, for these and several of the next.)
- `viewer/test/esc-page.test.mjs` (Playwright): one Esc closes one thing, what is on top: the Import preview,
  a menu, Settings, Measure, a zone's Values, the Selection; what is typed in a field first; HH, HR,
  Delete and Ctrl+Z with a card open, an import just made taken back; × on the Zones card and its button on the rail while sketching, in Edit
  sketch, + Split and Edit box, and those of the Areas card while drawing on one, with the question answered
  both ways; Measure, Areas and Pick points in the place of a changed box, the other cards beside it, Cut with
  lines in an area's details; another choice under Cuts, all lines deleted, each also taken back; the red note about a length, a size, an offset, a distance and the grid's spacing, Esc taking
  it back; Esc in the fields of + Add and Manage; Enter on Finish and beside it; the same drawing on an Area.
- `viewer/test/phones-page.test.mjs` (Playwright): a phone's browser with touch, tapped and swiped: upright, at
  three sizes, the panels, Quantities and Settings beside an element's details with a filter, a colour, Isolate
  and a cut on, every button in reach; a zone's Values closed with ×, a swipe and Back, the Back after it, and
  the browser's Forward;
  the prompt of a section box's arrow inside the screen; every line of the bubble's menus on a tablet; sideways, Back with
  the phone turned or not, small phones with a panel and the details beside each other; the icons of Hide,
  Isolate and Cut whole; nothing added to the history on a PC or a tablet. The layouts and the widths they
  hold for are in `src/screens.js`, for the CSS (`@media --phone`, `--wide`, `--sideways`, `--lowwide`, `--small`) and the code.
- `viewer/test/stretch-page.test.mjs` (Playwright): how tall a phone's panels open, at three sizes, and how they are
  stretched with a finger: a card, the details, Quantities, a card and the details at once; every × in reach and every
  list scrolled to its end; Fit model and Zoom to beside a panel, an Area marked and a distance measured there; the page
  made low as by a keyboard, turned, saved and opened again; Hide, Isolate and Cut in the details of a large phone sideways.
- `viewer/test/same-page.test.mjs` (Playwright): what two places say alike: how many the filter finds, in
  its panel and in the top bar, without zones, with them (parts, original, both) and with areas; a zone's
  Values open while a unit, a density, a zone's name, place or box or an area changes, also when what is selected
  goes; a type's number on a part marked as shared, by volume or by area.
- `viewer/test/quick-page.test.mjs` (Playwright): how often things are made, counted and not timed: Quantities'
  table and the colour legend once for an own value typed on a part or a zone, and for its Undo, right at
  once, also when the filter goes by it; a zone renamed with nothing cut again, its new name everywhere,
  what was unticked and its colour kept; renamed, or taken away too, while the elements are being cut. The
  table and the legend once, too, for a density typed or taken away, a zone added, moved, removed or its box turned (and
  the Undo of these), and Show Original, Both and Parts. A parameter looked through for dates once for each table: formulas
  with a parameter nobody has, or only what is filtered away, or only the areas; with dates and mixed units; cut by a zone,
  in the CSV, kept in the browser and in a saved file.
- `viewer/test/zonetotals-page.test.mjs` (Playwright): what a zone holds in its row, its details and
  Quantities by zone, against numbers worked out by hand; kN, lb and ft³ too, m³ beside m3 in a
  column; a density typed, what is typed there and not taken yet when a file is added, the element's own surface and mass, Save file; a Revit slab with layers, its materials and their volumes; a set of bars
  drawn thicker than its volume, cut by a zone; a number typed on a
  zone or on an area split at the zones, once in every total; the surfaces worked out while the page
  is idle, and at once when a zone comes before that.
- `viewer/test/owntab-page.test.mjs` (Playwright): Tab and Shift+Tab from field to field in own
  parameters, of every kind, for one element and several, a Zone's Values and an Area; what is typed
  at once stays and hides nothing; + Add, Manage and Import reached.
- `viewer/test/massrow-page.test.mjs` (Playwright): the Mass in the details, the new one at once after an own Mass is
  typed, cleared, imported or taken back, also where there was none; Tab on to the next field, with what is typed
  there; "shared" at a part's.
- `viewer/test/massgap-page.test.mjs` (Playwright): the switch for the densities (each place that says a mass is missing by it,
  the browser and Save file keeping it), the warning beside a Mass that is not complete, on phones too; the level of beams
  and stairs of an older export.
- `viewer/test/amounts.test.mjs`: the area and mass a file gives, whatever it calls them, also with a space or
  an apostrophe between the thousands; densities
  guessed, set, kept and saved; masses, of several materials too; Area, Surface and Mass as fields;
  a Zone's totals, and its number shared (`src/amounts.js`, `src/zones.js`).
- `viewer/test/outside.test.mjs`: the outside of a shape (`src/outside.js`): solids against each
  other, near and apart, layers, segments, thin plates, a sheet; Parts adding up; piles of blocks
  and tubes against every pair of triangles looked at one by one; big ones in time.
- `viewer/test/zonebits.test.mjs`: Zones where the quantities could come out wrong, each on a
  shape made for it: separate bits each in its own Zone (a U across one leg, a joint stepped at a
  shaft, a rectangle ending in one, a line from a wall's end to its door, two solids with a joint
  between them), a hollow with the solid around it, cracks no gap; a kerb beside the face drawn on
  with the pieces along it, and in no Zone where one was removed; a sketch's outer edges cutting
  the Elements it was not drawn on (a longer slab and girder under it, a round face over a wider
  slab); solids whose faces look in, a sheet with two sides; how far what is in a Zone reaches along
  a line, an axis or a turned box, and how much of the faces drawn on is in it (`src/zonesize.js`).
  A sketch's lines in any order (three zones for an end 2 mm short to 2 mm past, a net of over 30
  lines shuffled 300 times, a line drawn twice from either end, ends in the open, ends a hair from
  a corner or a crossing); a hole on the border: the line through it, two stopping at it, one along its
  side, lines that cross in it, each stopping at it, three zones meeting at it, a notch past the outer edge in none, by hand in m³ for floors, walls,
  beams, columns, recesses, shafts and three storeys; Edit sketch of zones drawn before that;
  zones along an arc of 20, 300 and 1000 m and along splines up to 1000 m long, each m³ of a slab, a wall and a beam to 0.01 %; a thin curved
  wall an arc runs along and slowly over; a deck cut by 20 joints and 10 arcs of 1000 m in time.
- `viewer/test/faces.test.mjs`: the whole face at a point (`src/faces.js`): a wall's side with its
  windows left out and a door counted as an opening, a round column and a curved wall as one face,
  a box's side not going round its corner, a face found again after it moved a little.
- `viewer/test/areas.test.mjs`: Areas in Node (`src/areas.js`, `src/areascene.js`): types, marking,
  Undo, saved and read back (damaged entries left out); their numbers, small openings not deducted, their sheet in front of the
  face, the same face from any point on it, in a file moved and turned, on a newer version of the
  element, on Parts, lost when the face is gone and back with it; shapes drawn, in one step, and
  drawn again.
- `viewer/test/facecut.test.mjs`: a face cut by lines (`src/facecut.js`): pieces that add up, a line
  short of the edge carried on, a closed shape partly past the face; a window or a door in one
  piece or divided by the line; which Area each piece goes on as when the lines change, or shapes
  are moved, resized, added and taken away.
- `viewer/test/areafix.test.mjs`: Areas where the m² could come out wrong, each on a wall made for
  it: found again when a column, a longer distance or a window takes the spot they were clicked at;
  nothing of an element's face twice for a type (its Parts beside shapes and parts by elements, a
  type changed, a corner given back by a split Area); openings framed by what stands against the
  face; doors in curved walls, in Zones too; an element exactly as far away as typed; shapes used
  mirrored.
- `viewer/test/fullface.test.mjs`: a full face in place of other Areas, in Node, the card (`src/areapanel.js`) with a stand-in
  for the page (`viewer/test/areas-card.mjs`): it takes only the m² it marks itself (another Area that divides the face, pieces taken off in Zones, several
  Areas in one Zone, openings, one with something on both sides of it), what others keep and the note about it, Zones
  changed after it, saved and opened again; own numbers: the same total before and after; everything back with Undo; an Area
  with nothing left, a piece of a split one, several at once; and some hundred cases made up at random, looked at spot by spot.
- `viewer/test/areaover.test.mjs`: one Area that comes over a part of another, in Node, with the same stand-in: Full face for a
  piece cut by lines, a shape drawn on the full face, Split at zones switched off, a click at the foot of a hidden wall; with
  Zones and without, two Areas behind the wall, openings, a shape over two walls, lines and shapes moved after it, the new one
  taken off, the kg by m², Undo, saved and opened again, a file saved when they counted twice; and hundreds of cases made up
  at random, looked at spot by spot.
- `viewer/test/covered.test.mjs`: a face cut by what stands against it (`src/covered.js`,
  `src/regions.js`): a wall past a partition, beams and columns as openings, how near, slits, sloped,
  open and inside-out bodies, two faces in one plane, lines on a part, which categories cut.
- `viewer/test/gentletops.test.mjs`: tops that are only slightly curved (`src/gentle.js`, `gentle-sample.mjs`), in Node: arches, crossfalls that change, crowns, and
  hundreds at random, clicked in any order: each m² once; on the card with the stand-in: lines, shapes, walls on it, Zones, openings, newer versions, moved and
  turned, saved and opened again, each m² by hand; files saved when each piece of such a top was a face. `viewer/test/gentletops-page.test.mjs` (Playwright): the same in the page.
- `viewer/test/shapesstay.test.mjs`: shapes drawn on a face whose rest was clicked, in Node, with the same stand-in: one more
  shape, one moved, made bigger, smaller or taken away, three and more, across others, inside another; every Area not changed
  stays, who takes m² gets their share of the kg, what was taken off stays off; openings, a wall, Zones, Areas on a Zone's
  Part with a shape between them, Save file; the text before Finish and the note; and at random, spot by spot.
- `viewer/test/displacement.test.mjs`: how an element went in a newer version (`src/displacement.js`), in Node, from points alone: moved,
  longer at an end, turned (its points in the same order, or another), turned and changed in one version, and two turns that do it, turned and nothing tells how, a version that is back.
- `viewer/test/turnedchanged.test.mjs`: Areas on an element that a newer version turned or moved and changed too, in Node, with the same stand-in: a curved wall
  slotted or longer, a slab with an opening, a slot, longer, each m² and kg by hand and a shape at its place; which are to be looked at; back, saved and opened again.
- `viewer/test/shapecorners.test.mjs`: shapes that keep two parts of a slab's top apart together (an L, a T, over the end of a strip, across a band along the edge, up to a line or a
  wall), and the slab longer there, in Node, with the same stand-in: no Area gets m² no one marked; each m² by hand, Undo, opened again, slanted edges, an Area on a Part, and what comes back as it was is as it was.
- `viewer/test/movedareas.test.mjs`: Areas on an element that a newer version has somewhere else, in Node, with the same
  stand-in: what is done after it is done on a slab that always stood there too, and both have the same m², kg and notes:
  the rest of the face clicked, shapes, lines, Full face, Cut by elements, a piece put back, Zones, a wall; the numbers when it is
  longer, thicker, up and down, on its end and on a round column; two versions and more, also with an Area taken off in between; the file moved and turned by hand, Undo of
  each step and of Replace, saved and opened again; an opening in the middle of a shape, whose own point is gone with it, and one that cuts a shape or a strip in two, from wall to wall or as wide as a Zone too, and a cut-out open to the edge; turned by any angle, in place too (a square by 90°, a rectangle by 180°), after an opening came, tilted, with its points in another order in the file: each shape, line and side at the same place of it; lines up to the edge of a slab that is longer, that end in a shape there or not, and up to a wall; shapes from edge to edge of one, and at one edge or none, with a pointed end or end to end, with an opening across them too, and at the inner corner of an L; what is cut in two when a wall goes, or a shape is drawn over a piece of it; and at random, with several versions, spot by spot.
- `viewer/test/slot.test.mjs`: Areas when a newer version has a slot right through the element, in Node: a face, a strip, a shape and
  a part up to the elements stay one Area on both halves, with their kg; Undo of Replace, saved and opened again; a half with an
  Area of its own, one that was two halves from the start, and Zones.
- `viewer/test/roundslot.test.mjs`: the same on a round column and a curved wall, drawn smooth (Revit) and in flat strips (IFC): slots level,
  upright, at an angle, two of them; a Part in a Zone, split at the Zones, windows and doors beside the slot, a piece with a slot all round it;
  the column moved, turned or thicker in the same version; a click on the other half, two halves from the start.
- `viewer/test/roundslot-page.test.mjs` (Playwright): one of each in the page, with Quantities, Undo and Save file.
- `viewer/test/roundparts.test.mjs`: Parts of a round column whose halves have other points between them, and of a curved wall with a window as high as
  the Zone, in Node: a click, its Perimeter, newer versions, Undo of Replace, saved and opened again, files from before with an Area on each half.
- `viewer/test/areastable.test.mjs`: the table of Areas in Node (`areas-table.mjs`, which also prints it): each kind of Area on
  a slab and on a curved wall against each change in a newer version, at its place, moved, turned by 20° and by 90°; each place
  that is still there has the Area it had. The cells wrong today are in `areas-known.mjs`, with their issue.
- `viewer/test/areasrandom.test.mjs`: Areas at random in Node (`areas-random.mjs`), the same cases each time, a few of each: round
  bodies in layers, slots, windows, openings, bands, a slab moved, turned, longer, walls and Zones that move. Place by place as
  before, the m² by hand (round bodies and bands), or beside a twin that did not turn or was so from the start. Many more: `areas-long.mjs`, by `npm run test:areas`.
- `viewer/test/arearules.test.mjs`: the rules about which halves and pieces are an Area's after a newer version, an example for
  each. `node test/areas-rules.mjs` breaks the rules of `src/areascene.js` and `src/displacement.js` one by one in a copy and says whether a test notices.
- `viewer/test/ownbodies.test.mjs`, `ownbodies-page.test.mjs`: Areas cut by the other bodies of their own Element (`bodiesOf` in `src/split.js` tells them apart), on
  made-up piers, slabs and random boxes worked out by hand; files saved before that.
- `viewer/test/areaby.test.mjs`: Areas cut by elements in Node: the choice and the distance saved,
  the parts clicked, the corner two walls share, lines on a part, a newer version, exploded and
  mirrored elements.
- `viewer/test/areazones.test.mjs`: Areas split at the Zones in Node (`src/zonecut.js`,
  `src/areascene.js`): the pieces add up to the face, windows and holes shared by the Zones, flat and
  curved, a Zone in the middle of a face or in two places of it, with lines, shapes and elements
  against it; Zones changed, removed and renamed; a piece off and back; never counted twice with
  one marked on a Part; a point right on the line between two triangles is on their Part after a
  click, a drawing, a moved Zone and Save file opened again, up to a hundredth of a millimetre
  beside it, for small and big triangles alike.
- `viewer/test/clash.test.mjs`: the clash check's measuring in Node (`src/body.js`, `src/clash.js`):
  how deep a beam's end, a slab, a pipe, a wall modelled twice and a bar inside go, straight and
  turned; what only touches; something thin gone right through (steel sections, pipes, plates, a nut
  on its bolt), and not a corner cut off something thick; terrain; distances and free height; hundreds of boxes turned any way against a count
  of points, and thousands of thin ones against moving one out of the other; the pairs looked at.
- `viewer/test/clashes.test.mjs`: the checks in Node (`src/clashes.js`, `src/clashrun.js`): sides,
  what a run does to statuses and notes, a limit put up and down, what is left out (categories, a type, one element) and put back, files not there,
  added or changed, groups, an element's clashes on either side, Undo (after another run too), saving; a run in portions, stopped, with pairs left out.
- `viewer/test/clash-page.test.mjs` (Playwright): the Clashes card with two files and with one: a
  clash in the model, Escape, statuses, notes, Undo, run again; categories, the arrow keys;
  distance, free height, units; a file moved, replaced, taken out, put back and added; a View,
  Excel, Save file; what is shown now as a side, by element in one file; a type left out from a clash and in the form, a new check from the
  filter, overlaps, touching and gaps told apart; a rod through a thin plate;
  with no workers.
  A window on the border of two zones: each piece of the wall's side its own m² and openings.
- `viewer/test/areazones-page.test.mjs` (Playwright): Split at zones in the card, the drawing and the
  details; the pieces' m², own values, Hide, Quantities by zone, Undo, Save file; a shape across
  zones, its lines edited; one marked on a part, then all of the face.
- `viewer/test/areacut-page.test.mjs` (Playwright): Cut with lines: the pieces' m², type and own
  values, Undo, Esc; a piece taken off and marked again; lines edited, added and removed; Quantities,
  Hide, Explode with the pieces' edges, Save file; + Sketch in Zones drawing as before.
- `viewer/test/areashare-page.test.mjs` (Playwright): own numbers of an Area cut with lines: shared by the pieces' m²,
  the same total in Quantities before, after and after Undo, what does not add up the same on each; a piece cut
  again, the lines moved and taken away, split at the zones as well, shapes, Save file.
- `viewer/test/fullface-page.test.mjs` (Playwright): the same in the page, in the details, with a click and from the note: the sum, the same total in Quantities before, after and after Undo, what does
  not add up kept; three parts, another type and shapes beside them, split at the zones with a number in one zone, areas
  on a zone's part, several faces at once, Save file; the areas that stay beside a full face, and the m² in Quantities.
- `viewer/test/areaover-page.test.mjs` (Playwright): one Area that comes over a part of another, in the page: the four ways of
  `areaover.test.mjs` with their m², the note and the totals in Quantities, Undo, Save file, a file saved before.
- `viewer/test/shapesstay-page.test.mjs` (Playwright): the same in the page: one more shape after the rest was clicked, Edit
  the shape on either, one made bigger, one taken off; the totals in Quantities, Undo, Save file.
- `viewer/test/movedareas-page.test.mjs` (Playwright): the same in the page: the rest of a face clicked after Replace, or
  before it, a piece cut with a line, a drawing left with Esc and opened again; the totals in Quantities, Undo, the file
  moved and turned in Files, Save file.
- `viewer/test/areas-rooms-page.test.mjs` (Playwright): Areas on a small model of walls with windows
  and elements against them (`viewer/test/rooms-sample.mjs`): openings under a type's limit not
  deducted, in the card, the details, Quantities, a window divided by a line, Save file; faces cut
  by elements: the switch, both m² by the pointer, covered spots, the distance, lines on a part,
  one or several changed in the details, a file added and replaced, Save file; a moving pointer not
  held up by a face with much against it, a resting one told all; shapes drawn on a face, less the
  window in them, more of them, on a part, on a face marked already, Save file.
- `viewer/test/areas-page.test.mjs` (Playwright): Areas in the page: marked and taken off with a
  click, a double click marking once, two types on one face, Undo and Ctrl+Z, types renamed,
  hidden and removed; the details panel, own parameters, several at once, Delete; Quantities of
  areas, elements or both, Filter, Colour by; hidden and exploded with the element; on Parts;
  a file moved, replaced by a newer version and put back; Save file, and Measure taking the face
  under an area.
- `viewer/test/parts.test.mjs` (Playwright): Zones and Parts in the page (`src/partscene.js`):
  + Heights cutting the Elements it crosses into Parts whose shares add up, whole Elements
  counted; Show Parts / Original / Both; a Part clicked, inspected (its Zone, numbers marked
  shared) and hidden by itself, Ctrl+Z; + Box from the Box cut dividing only the selected; rename
  (a name taken refused), reorder (the first wins where Zones overlap, by the heights its Parts
  reach), remove, with Undo; + Split by two points, every N m or at distances; a View keeping
  the switch and a hidden Part; Save file keeping the Zones, cut again when the copy opens. A
  new Zone dividing what is shown when some are left out: not the filter's hidden matches, not
  its Ghosts, not an element hidden by hand, every element it crosses once nothing is left out.
  Then the Parts elsewhere: the Filter matching a Part on its own values (the Zone facet, a rule
  on Zone, the search; the list naming Parts by Zone; an Element wholly in a Zone matching it);
  Quantities and Colour by counting each piece once (Show Parts, Both, Original; by Zone); own
  values typed on a Zone in the details panel, taken by its Parts and the Elements wholly in it,
  a cut Element's taken by its rest, a Part's own winning, where a value comes from shown; the
  Zones sheet exported, cleared and imported back by name; Save file keeping them. Then + Sketch:
  a slab's top clicked, lines drawn with the mouse (Esc drops the line being drawn, Backspace a
  point, Enter and a double click end a line without fitting the view, the first point clicked
  again closes a shape), short ends carried on, four pieces each a Zone of the one element shown
  (the filter's, then isolated by hand) whose Parts are their piece times its thickness, one Undo,
  with nothing selected or left out the element drawn on; a rectangle half past the selected
  slab's edge a zone as drawn, what it cuts chosen before Finish (this element, the selected, one
  more clicked and taken off again with the drawing kept, all of them: the slabs beside and under
  it too), one missing the slab said; + Heights with the same choice, its heights typed staying,
  Edit sketch changing it, Clear all asking and one Undo; a click on
  empty space drawing on the grid's level, a line alone nothing, a rectangle dividing the four
  floors' slabs under it, Edit sketch there again; the selected slabs cut straight
  through, drawn on the scene exploded by level and from the centre (the line where it is drawn,
  the plane where the slab is built), the Parts staying exploded and taken in by Fit model, the
  Hide / Isolate / Cut bar hidden while sketching. The drawing aids: a grid of 1 m, 10 cm closer;
  along and square to the face's axes, free at 18°, Shift keeping it along; 2,5 typed and Enter,
  4 typed and a click, a length that is no number noted; square to the line before, to where it
  meets the far edge; Snap to the grid; a rectangle by two corners, its size typed (2 x 1,5), a
  double click none, one started on a line at 45° along it, Finish making the pieces Zones; Pick
  edge with no offset noted, 2,5 typed from the model and Enter (kept for the next), a click on
  another edge, a line drawn moved 1 m above and below as pointed, 20 m off the face noted;
  Esc in the field clearing the offset, 1 typed from the model. Modify: a line clicked showing
  4 m to the slab's edge, 2,5 typed and Enter moving it, a drag with Snap to the grid 1 m (no
  shader compiled on the way), an end dragged to a grid point, then 7 px under the pointer, Ctrl+Z
  and Ctrl+Y across a change of tool (the Zones untouched), Delete and Ctrl+Z, Esc letting go of
  it; a rectangle's top typed 2 m from its bottom, Finish. Labels: Finish on the top slab
  exploded from the centre, each Zone's name and area (Length: 10 m each; Volume: its Parts
  added up; the choice kept in the browser) in the middle of its piece, on that slab
  where it is drawn and on screen there (only its Parts there count), off and on, none with Show
  Original, one gone with its Part hidden while the slabs under it show theirs, renamed, gone
  with the Zones (Ctrl+Z). Edit sketch: the line drawn and the slab kept with the Zones, a
  Zone renamed and a Part hidden, the line on the face again in Modify, Esc leaving it, then
  moved 3 m from the edge and Finish keeping both Zones, the name and the hidden Part; Ctrl+Z.
  Totals: a Zone's row with Volume, Area, Surface and Mass at first, the same as Quantities by
  zone (grouped by Zone, those columns), in dm³ and cm² after Settings, all but the Area unticked
  (kept in the browser).
  The grid at X 2.5 and Y 2 typed: Snap on, a point to (-2.5, 1) from the slab's corner, a line
  2 × 2.5 m along x and 2 m along y; 0.01 too fine to draw at that zoom; a wrong spacing noted;
  both empty: by the zoom again.
  Settings in millimetres: + Heights from 98500 to 116000, 100000 and `105 m` typed giving the
  same Zone as 100 and 105 in metres, the list in each; a sketch's grid of 1000 mm, 2500 typed
  putting the point 2.5 m on, a wrong length noted in millimetres.
- `viewer/test/ownfile.test.mjs`: own parameters as an Excel file (`src/ownfile.js`): the sheet
  of definitions, and the values of the elements in the scene when asked; read back, or typed by
  hand (columns in any order, kinds in words, a list with ";", a format as an example, a wrong
  kind named); the preview against another model (new, a list gaining values, another kind
  skipped, a file's name renamed), values only where Element keys match, one Undo; Parts on the
  Values sheet by key and the Zones on a sheet of their own, read back by name.
- `viewer/test/ownimport.test.mjs`: importing own parameter values (`src/ownimport.js`): CSV as
  Excel writes it (";" or ",", quotes), an .xlsx with shared strings, date cells and booleans
  (deflated, as Excel saves it) and in other encodings, units turned, rows matched by Element key, Unique ID / GlobalId or Element ID
  (an ID two files share is unclear, and which ID it was; a subtotal is no element), columns into existing or new
  parameters with the kind guessed, values that do not read counted, a column with a `1,234.5` in which
  `1,500` is no 1.5, one Undo; the Unique ID
  column of a Quantities file of every element, read back, and its Element key and File columns with two Versions of a File.
- `viewer/test/own.test.mjs` (Playwright): own parameters made in the details panel, a name a file
  has refused, values on one and on several (varies, ×, a wrong number, Esc), a list growing, one
  Undo history with Hide; Filter, search, Colour by and Quantities using them; Manage (rename
  followed in the filter, colours and saved views; delete asking first and Ctrl+Z bringing it back);
  Save file and the copy; filling one in on a phone; Filter's Set value on the matching elements
  (the count on its buttons, a list value added, Clear, Ctrl+Z); the Excel file of every
  element filled in and imported back through the preview, one Undo, a dropped CSV going to
  the import, a table with no ID column, the preview on a phone; date formats (made with + Add,
  typed any way, the calendar's day or month picker, changed in Manage with Undo, in Set value
  and Colour by); the row buttons on an own parameter's name (hidden while its field is typed
  in; Copy, Filter on value, "has value" when the selected differ, Colour by, Add to Quantities);
  Export to Excel from Manage with and without values, and Import… of it in another page (the
  preview's ticks and states, the values, Ctrl+Z, definitions only, the preview on a phone).
- `viewer/test/viewstate.test.mjs`: what a View remembers (`src/viewstate.js`, words in
  `CONTEXT.md`): every feature saved and taken back the same in one pass (the scene drawn once,
  then the camera and the selection, one element or several), Whole model (the files and axes switched off stay off),
  a View without a feature's state (none of a clash ends the one looked at), the words in the list, Save file leaving out the files not in
  the scene, and a file's share taken when it goes and given back when it comes back.
- `viewer/test/own-table.test.mjs` (Playwright): a table of every element out of Quantities and back
  with values for the parts of a cut element; its own number shared by its parts, in the details, the
  filter and the totals; a plain CSV of Central Europe, a length turned from mm;
  Undo of a change that is not the last; what is typed while the group is drawn again.
- `viewer/test/ownstays-page.test.mjs` (Playwright): an own parameter picked in the zones' Totals and renamed, in their
  rows and in Quantities by zone; a zone's colour and transparency when it is renamed, and not the next zone's of its
  old name; a table of every element out and back with two Versions of a File open, opened in the other order too, and why rows are refused; the note of
  Replace on own values of parts that are no longer there, and of a drawing read in other units; a file's colour when it is
  replaced, a removed zone's colour; own parameters exported with values and two Versions opened in the other order; an
  element in two rows. Undo of the renames, the removal and Replace.
- `viewer/test/filter-page.test.mjs` (Playwright): the filter's lists after a view, a zone renamed or
  gone, a file replaced; marks that start like a number, dates that can't be read, names that differ
  in capitals; Set value's Add it.
- `viewer/test/measure-page.test.mjs` (Playwright): the laser over things cast in an element or under
  it, to a cut, on a curved deck, on decks with overhangs (a web, a box, an I, a beam under a slab), over a web under its kerb, on undersides, at walls of its own element (one of three bodies: turned, mirrored, exploded), with
  sides that lean, on roads rounded in height, curved in plan, with slanted ends, kerbs and joints, between two files when one is moved (a saved view too); Add cut on a slope; the Cuts panel and the pointer saying the same.
- `viewer/test/quantities-page.test.mjs` (Playwright): Quantities of a Revit export and an IFC
  together: the volume to start with, how many have none, averages, what Excel says; the decimals of Volume (m³)
  on the page, in Excel and in CSV.
- `viewer/test/manyelements-page.test.mjs` (Playwright): more elements than a function takes as arguments (about 124,000; here
  1,000, with 1,500 boxes): Max, Min and Every element in the table, the CSV and Excel, and the label of a zone drawn over all.
- `viewer/test/qto.test.mjs`: quantity take-off (exact values before rounded text, units and
  decimals, grouping, subtotals, Sum/Average/Min/Max, sorting, one row per element, formulas
  and their errors; a cut Element's Parts a row each; columns in the units of Settings: dm³ and
  m² with 1 decimal, mm in cm, a formula as written, the defaults as without Settings; each
  number added up read once from an element, and whether a parameter has dates asked once for a table; a unit written two ways one, m³ and m3; Volume (m³) with
  three decimals at most, a number below 0.000001 added up as any other; Min and Max of 130,000 and 300,000
  elements in one row, and a row for each of 130,000), CSV for
  comma and point regions, and the .xlsx zip (CRCs, parts, cells).
- `viewer/test/units.test.mjs`: the units of Settings (`src/units.js`): the defaults as before
  (metres with 3 decimals, m² with 2, m³ with zeros dropped), mm, cm, km, cm², dm³, t and g with
  the decimals each starts with, a field's value and a rough size, units and decimals not
  offered, kept in and taken back from the browser (nothing kept, a broken or blocked store),
  a parameter's number in SI by the unit of its text; one name for a unit written two ways (m3, CF, lbs), and none
  of them known to rules, masses and imports that were not before; the one reader of every number typed: a point or a comma as the
  decimal sign, thousands apart, two marks refused with how to write them, each kind of value with its units, several
  lengths, a rectangle's size, an own parameter's number in another unit; the one writer (a point, no thousands),
  and what it writes read back as the same for every kind and unit.
- `viewer/test/numbers-page.test.mjs` (Playwright): numbers typed in the page's fields (densities, filter rules and a
  saved view or a clash check with one that is refused, file moves, heights, a clash check's limit, the cuts, a CSV
  imported): read alike, what is refused said with how to write it, a field that stays showing what was read; with the
  browser's region set to en-US, de-DE, sr-Latn-RS, fr-FR and de-CH: every kind and unit written alike and read back as
  the same, and the page showing the same; colours picked for a range under its steps' old names found again.
- `viewer/test/viewer.test.mjs` (Playwright, headless Chromium, `file://`): loading, picking,
  explode and exact Reset, every operator, Isolate/Ghost/Hide, search, facets, the list,
  Copy IDs, Download .glb, hide/isolate from the bubble and the keys, property row actions
  (Add to Quantities: a number as a column, the rest to Group by, never twice),
  colour by (theme change included; the picker's Palette and Custom tabs, keys, Esc, phones;
  picked colours drawn, remembered, kept in a view, reset; Transparency drawn see-through and still clicked,
  remembered, kept in a view, reset), the cube (ghosts from the filter, Isolate, the legend and
  missing colour values; Hide still hides), cuts (picking through them, dragging the arrows,
  turning the box with its field and its round arrow, Box cut fitted to skewed elements; the
  box's top dragged to a slab's top taking its level exactly, near a zone's top taking it,
  not with Shift, up over the slab going with the pointer; an arrow clicked taking 0.25 typed,
  Esc closing it with the selection kept),
  turning about the selection (an element clicked aside staying where it is on the screen, the
  target moved to its depth with the view unchanged, drawn see-through in a pass of its own;
  with none, about the middle of the view),
  several selected (Ctrl+click and Shift+click on the model and in the list; Hide, Isolate, their
  menus, the keys, Box cut and F on all of them; a view and Save file keeping them, and an older
  page's view with one; the inspect panel's list with the total volume, × and Copy IDs), measuring (corner snapping, exploded model, laser hits on element faces), quantities (exact
  totals, the filter, columns, grouping, sorting, rows that isolate or hide, formulas, the
  Excel and CSV downloads, remembered setup, resizing), the layout on desktop and phone (icons,
  folding model information, closing the details sheet with ×, a swipe and Back, a page opening
  on a phone with the Views card and a selection), Settings (Show the grid: a view and Save
  keeping it; the units: millimetres in the title card, dm³ in the details and Quantities' total
  1000 times the m³ one, the areas at their default as written; Dark kept after a reload with
  the units; Auto; Metric defaults), drawing only
  on changes, views (saved, shown again, Whole model, Update, Delete) and Save file (the copy
  opens as it was left with its views, saving that copy again keeps them, the .glb inside is
  byte for byte the same), the batches following selection / hide / ghost (a Ghost plain grey whatever its colour),
  memory (the .glb kept gzipped, no copy for Ghosts, Download .glb the exported bytes), the same hits with and without
  the spatial index and the lighter versions, and measuring 1234.5 mm and 16 mm 20 km out.
- `viewer/test/layout.test.mjs`: the workspace: a panel over the 3D view, one at a time, as tall
  as what is in it (Explode's buttons their own height, the model clickable below it, Filter down
  to the hint, clear of Quantities), the view keeping its size and the model its place, the
  panel's edge and its grip, dragged and remembered; the window resized, the view staying fitted
  (not once moved by hand; Fit model fits it again, from the same side); a file opened from the
  start screen fitted to its view; the top bar keeping its height with what is hidden in it;
  Properties only while something is selected, as tall as what is in it, without Hide / Isolate
  / Cut on a PC, folded away with » and back from its tab, remembered, the bubble and the dot at the
  clicked point all the while; the bubble clear of
  Properties and of the panel on the left where it reaches, under a short one where it does not;
  on a narrow PC screen the panel on the left clear of Properties; the right-click menu (the
  element under it selected, Zoom to, Hide, Isolate, Cut, Show all on empty space, none after a
  right-drag that pans).
- `viewer/test/models.test.mjs`: placing files by survey or their own coordinates (millions of
  metres out and turned, to well under a micrometre), two files in one page (filter, colour,
  explode, Save file and reopen, each file's .glb), Add file (.glb, .html, a drop), the File
  facet, hide, Hide and Isolate of the Same file, a long title inside the header, typed and two-point moves, a view and Whole model drawn in one pass, one Click mode at a time (Measure and Pick points), removing a file with its saved views kept right, Undo and
  Put back bringing it back as it was, and replacing a file with a newer version (kept, new and
  gone elements, what carries over, the question when most are gone, Undo), own parameter values
  following a newer version by key (the note counting those left out, back with the previous
  version), and a file added with a parameter of the same name renaming the own one.
- `viewer/test/ifc.test.mjs`: IFC units and values, survey coordinates, the .glb writer, and
  the converter on a sample IFC with known answers (`ifc-sample.mjs`: millimetre units, a map
  conversion turned 30°, property and quantity sets, a type, materials, two beams sharing one
  geometry, IFC and computed volumes) and on one of awkward shapes (a mirrored door leaf, a loose
  sheet, a wall without an end face, a site with a terrain, an opening's volume, quantities and
  properties with units of their own, pressures and U-values) and one of round ones (columns, pipes, bars, piles
  cut by an opening, holes in slabs, curved walls, an ellipse, used again and scaled; in mm, feet and metres, IFC2x3, IFC4 and 4.3), whose
  volumes, surfaces and faces are compared with those worked out by hand; elements with very many openings; steel sections and rounded
  rectangles against the steel tables and by hand, with and without fillets and slopes; elements that share a shape, each with its own openings, in every order; columns
  whose outline is one full arc; elements without a shape, or with one of several bodies missing, and what Files says of them; a mirrored section; in the page: adding the IFC from `file://` with every
  network request blocked, where it lands, the inspect panel, the phone's question, and Save
  file keeping it. `PB_IFC_DIR=<folder>` also converts the IFC files in a folder (read only).
- `viewer/test/round-page.test.mjs` (Playwright): a round column of an IFC that gives no volumes, in the page: its volume,
  surface and mass, an Area on its side and on its top, its Parts in two zones, the totals of the zones and of Quantities, all by hand; the volume, mass, Parts and Quantities of a steel beam too.
- `viewer/test/solid.test.mjs`: what an IFC shape's volume is (`src/ifc/solid.js`): solids wound
  out, in or mixed, with end faces missing, with a corner on a neighbour's edge, in millimetres;
  sheets and terrains, which have none.
- `viewer/test/flight-page.test.mjs` (Playwright): the camera's flight with Fit model and a saved view, by a
  clock and frames of the test's own: as long at 5 as at 60 frames a second, to the same place, and at once
  with reduced motion.
- `viewer/test/faceedges-page.test.mjs` (Playwright): the edges of the face under the pointer, for Align to a
  face and for a side of the section box dragged, after its file was moved along the face, replaced by a newer
  version, or the scene exploded.
- `viewer/test/files-page.test.mjs`: a saved page's files opened from the start screen and added to a
  scene turned elsewhere, lying to each other as before; a drawing whose survey switch was changed,
  put back and saved; one file's name and eye in Save file.
- `viewer/test/scene-page.test.mjs`: the whole model drawn after a zoom to a bolt, and a part of a
  3 km model from close by; a mirrored part lit as one that is not; lighter versions of shapes in
  millimetres; tree rows of equal IDs in links; a .glb of another program; IDs copied; volume 0.
- `viewer/test/alignment.test.mjs`: alignment geometry against buildingSMART's IFC 4.3 sample
  values (each segment ends where the next starts), heights on gradients and arcs, stations and
  their marks; the converter on an alignment in millimetres and degrees at state-grid
  coordinates with a station referent (`ifc-sample.mjs`, an independent integration for the
  clothoid); in the page: the axis, its labels not overlapping, its tree row, Save file keeping
  it hidden, and a light grid with files thousands of kilometres apart; + Split along the axis
  (the axis with two deck slabs, opened in the empty app): the axis clicked a few pixels off or
  chosen from the list, stations typed (one that could be two refused) and every 25 m on round stations, the Zones named by
  their stations, the slab on the straight halved and the one on the arc cut on the radius
  (against an area worked out apart), a station off the axis refused, Save file keeping them.
- `viewer/test/app.test.mjs`: PB Viewer's page (no model, its manifest, icons, worker and
  notices), the start screen served over http with its offline copy, and that copy from a file
  with no network: a file it cannot open, an IFC dropped to start, Add file, Save file and the
  saved page reopening with both files. The offline copy with internet: quiet when the site has
  its build, a newer build offered and saved as a working copy, nothing offered half-way through
  a deploy. Over a real http server with GitHub Pages' caching: a
  new build shows on the first visit after it, even one a minute after the last, and offline
  keeps the newest.
- `viewer/test/dwg.test.mjs`, `dwg-geom.test.mjs`: drawings to our .glb (`src/dwg/`), on a
  drawing the tests write with acad-ts (`dwg-sample.mjs`): DXF and DWG, entities, a block with
  its base point turned and scaled, ByLayer and ByBlock colours, layers off and frozen, units,
  survey coordinates far from the origin, a stray shape that moves neither, geolocations (the
  grid, a local grid turned on it, degrees), blocks on layers switched off, a polyline's elevation
  in a raised block, closed and periodic splines, MESH, paper space in an older DXF, what is
  damaged or has no length counted, Civil 3D parts per layer and annotation left out, a damaged
  shape, true colours and what stands in for an object saved without its shapes; the .glb through the glTF validator and GLTFLoader. `dwg-page.test.mjs` (Playwright): adding the
  drawing in the page, its lines drawn in their colours, clicked a few pixels off and tinted,
  colour 7 following the theme, a layer switched off hidden, the Tree by layer, Files' details,
  the survey switch placing it with the synthetic model's shared coordinates, and a drawing
  without units read again in millimetres, replaced by a newer version (its units kept, what is new
  on a layer switched off hidden), saved, and the saved page added to another with its survey
  switch as it was, a line 900 km from the rest left out of the view (Files says so) and framed when
  only it shows, a block round the drawing with a point 1,000 km down or up too, the view, the
  heights and Explode as without it; an object with 200,000 lines saved with it, in a DWG and in a DXF, opened with
  all of them; zones from a drawing of pours: + Sketch in the open,
  Pick line over a closed outline's side naming its layer, a click laying it on the grid's level
  (its plan area), nothing there a note, Every line on its layer taking both outlines and the
  line (not another layer's), Finish making a zone of each outline dividing every element it
  crosses; on a slab's top face, a layer of joints as many short open lines, some short of the
  edge, some past it, one off the slab, one drawn again beside the joint across it: the lines
  that come onto it joined, the slab divided into its pours and two slivers red, Join them
  joining each to the piece beside it, Ctrl+Z and Ctrl+Y, Finish keeping it, Edit sketch
  joining them again. 3D solids in a drawing: a box's `volume_m3` to the
  last digit, a block of them inserted scaled (to 1 mm as inserted) and mirrored (facing out), a
  region, a solid with a face left out and a block with a solid that cannot be read without one, nor a Surface;
  arcs, circles, bulges, ellipses and Civil 3D arcs within 1 mm of their curve in every unit and in a scaled
  block, never fewer pieces than 64 to a circle, a limit for damaged radii, their Length to 1 mm; splines the same (bent both ways, uneven, with a corner,
  an arc with weights, by fit points, 1000 control points, damaged), small ones with the points they had, and which points
  only draw them said in the .glb; an arc of 300 m and a spline of 100 m
  taken whole by one click of Pick line, with an offset, and drawing and Measure going to their ends; why a solid has no Surface in the details, Files, Filter, Colour by, Quantities
  and a Zone's totals, saved, and replaced by one that is whole; lofted
  faces drawn with the solid's volume, or said to have none, in the details, Files, Filter and a zone's parts.
- `viewer/test/propsets.test.mjs`: property sets (`src/dwg/propsets.js`), on records written the
  way Civil 3D keeps them (`propsets-sample.mjs`): read whole; with a bit or a text more or less, a
  type not known or a value that fits no property, not read and named; how the reader keeps them.
  `dwg.test.mjs` has them as parameters and in a note, `dwg-page.test.mjs` as groups in the
  properties and a sum in Quantities.
- `viewer/test/strays.test.mjs`: which of a drawing's elements lie far away from all the others
  (`src/strays.js`): a few far off, the last one of a small drawing, a block round the middle with a
  point far down or up, one that holds nearly everything; a border or an axis round the
  middle, a mast or a shaft that is none, a second part of the drawing that is none.
- `viewer/test/acis.test.mjs`: 3D solids' ACIS data (`src/dwg/acis.js`, `acismesh.js`), in its
  text form (ACIS before 7 too) and AutoCAD's binary one, on solids written in `acis-sample.mjs`
  (a box, a cylinder, cones, a hemisphere, a block with a round hole, with half a ball on it and
  sunk into it, with a conical pit and with a ball left empty inside, a whole ball and ring, half a
  torus, blocks with a Bézier top):
  meshed closed, every triangle side meeting one other the other way round, the volume to 1 part
  in 10,000; a face that cannot be meshed counted; vaults and piers lofted from one ellipse to another,
  one all the way round, by the B-spline kept near them, to 0.1%; one that ends in a point (a third of its base times its height), also with edges that
  curve into the point, and left out where the solid has no corner there; a slice across a bumpy loft whose edges have very many points; other kinds kept the same way; that B-spline
  missing, there twice, cut short or beside the face: left out, never guessed; one a little over 1 mm beside an
  edge that says it is no more exact than that: read, and refused when the edge says otherwise; a thin solid drawn without a volume; the same
  vaults and piers with a side that is a B-spline itself, to 0.1%, one that ends in a point too; parts of cones, and solids from one bow to
  another, whose such side was once split without end, up to 6.5% off, at coordinates of over a million too; what a side that can't be split
  finely enough lacks, worked out.
- `viewer/test/tree.test.mjs`: the model tree of an export and of an IFC (assemblies, parts,
  elements outside the structure, a looping file, the same ID in the model and in a link placed
  twice), and the Tree tab (ticks, Undo, a file's tick,
  Isolate, picking in the model and in the tree, Ctrl+click and Shift+click on rows, arrow keys).

## File format

A page saved with **Save file** has its views in front of the model, in
`<script id="rte-views" type="application/json">`: `{ version: 2, savedAt, start, views: [{ name,
state }] }`, where `start` is the state the page opens with. A state holds the camera
(position and target, viewer metres), explode, the filter (search, rules, unticked checkboxes,
mode), the cube, the grid, colour by (parameter, kind, picked colours as value -> #rrggbb, transparencies as value -> percent; a number the viewer works out, or a step of a range of them, in SI without a unit, whatever Settings say: `"3.6"`, `"8.12 – 12"`), hidden / legend-unticked / isolated elements, the cuts (planes, the box in its own frame and its turn; `snug` on a plane put onto a face, and the list of the box's sides that were: they cut 1 mm past it),
measurements (points as `{ k, p }`: element + point as built; a laser's `beams` (`bent`: along a rounded face, by way of the clicked point) and `info`, with `n` the face's direction and `stale` when a file moved since, so it is taken again when shown), the selected elements (one Element
key, or a list of them when several are selected, the one picked last at the end) and the
Quantities table (`spec`: `groupBy`, `columns`, `itemize`, `sort`, `count: false` without the Count column, `of` when
only `elements` or only `areas` are counted). The model in a saved page is the same .glb, packed again.

Own parameters are saved next to the views, in `<script id="pb-params" type="application/json">`:
`{ version: 1, defs: [{ name, kind, unit?, list?, format? }], values: { "<Element key>": { "<name>": value } } }`,
with kind `text`, `number` (and its `unit`), `yesno`, `list` (and its values in order) or `date`
(and its `format`: `yyyy-mm-dd`, `dd.mm.yyyy`, `yyyy/mm/dd`, or a month: `yyyy-mm`, `mm.yyyy`,
`yyyy/mm`; `yyyy-mm-dd` when missing, as in files saved before formats), and each value a
string, a number, true or false, or a date as `"2026-12-10"` (a month: `"2026-12"`). Only the
elements in the scene are written. Views do not hold own values: every view shows the same ones.

Zones are saved in `<script id="pb-zones" type="application/json">`:
`{ version: 1, show, zones: [{ id, name, kind, ..., only }] }`, in order (the first wins where
they overlap), with `show` the Parts visibility (`parts`, `original` or `both`) and each Zone in
Scene coordinates: a `box` with `min`, `max` (in its own frame) and `angle` (radians about +Y), a
band of `heights` `from` and `to` (Scene y), a `segment` along a level line, `origin` and `dir`
in plan (`[x, z]`) and `from`, `to` (metres along it, `null` for an open end), or a `sketch`'s
piece: `plane` (`origin`, and `u`, `v` unit and square, the face's normal `u × v`), `outline`
(`[[x, y], ...]` on that plane, anticlockwise), `holes` (shapes drawn inside it, clockwise),
`area` (m², as drawn, past the face too), `sketch` (its drawing's name, `"Sketch 1"`), and for Edit Sketch
`lines` (that drawing's lines, `[{ points: [[x, y], ...], closed, along? }]` on the plane, the same in
each of its pieces; `along`: which points, by their place, only draw a spline of a drawing) and `on` (the Element key drawn on; `null`: drawn in the open, on none; neither
in files saved before, whose sketches cannot be edited; a hole of the face on the border of pieces is
part of their outlines, not in files saved before that), and `joined: true` when its slivers were joined to the pieces beside
them (Join slivers, so Edit sketch joins them again); it cuts as an endless
prism square to the plane, along its edges (an Element reaching less than 3 cm past an edge is
not cut there: such wedges are where Revit drew a curve's chords differently on two faces; one that goes
on behind a cross-section that near is cut); or
`stations` along an alignment axis: `axis` (its name), `from` and `to` (stations, `null` at an
open end), `path` (its own stretch of the axis in plan, `[[x, z, heading], ...]` from where it
starts to where it ends, heading in radians from +x towards +z) and `width` (`[left, right]`,
metres each side); it cuts as an endless vertical prism over that band, square to the axis at its
ends, so it still cuts with the IFC file removed (a viewer older than these zones skips them). `only` is the
Element keys it divides, or `null` for every Element it crosses. The Parts are not saved: the page
cuts the Elements again when it opens. A Part is named by its Element key and its Zone,
`<Element key>~z3` (the rest of the Element: `<Element key>~`), so views can hide or isolate it;
a view also keeps `parts`, the Parts visibility. Own parameter values of Zones are with the
others in `pb-params`, by `zone:<id>` (`zone:z3`), and a Part's by its key.

Clash checks are saved in `<script id="pb-clashes" type="application/json">`:
`{ version: 1, current, checks: [{ id, name, a, b, kind, limit, usual, skip, out, run, elements, clashes }] }`.
`name` is empty while the check is called by its sides. A side (`a`, `b`) is `{ file, link, categories,
keys, filter, without }`: a file's entry (`null`: all) and the name of a linked model in it (`""`: without its
links; left out: with them), categories (`null`: all), or the keys of elements selected or isolated by
hand, or a filter as views save it (with `files`, the entries of the files it leaves out), and
`without: { keys, files }`, the elements hidden by hand and the files switched off when it was chosen. `kind` is `overlap`, `distance` or `height`, `limit` metres, `usual` true when
what belongs in each other (bars, unless both are bars; insulation on pipes; Parts in their element) is left out, `skip` the pairs of categories left out by
hand, `out` what is left out against everything: `{ type }`, a type's name in any category, or `{ key, category, name }`, one element.
The clashes found before of what is left out since are among the others. `run` is `{ at, files, names, asked }`: when, how each file stood (its number of elements, its place
and, after `#`, a number for its elements' shapes), what those it looks at were called, and what was
asked, to tell when a run is out of date. `elements` has `[key, category, name, type]` (the type left out when it is the name) once for
each element, and a clash is `[A, B, value, [x, y, z], status, since, note, from, to, more]`: places in
`elements`; metres (`null`: two open surfaces that cross); the point in Scene coordinates; 0 new, 1
active, 2 accepted, 3 resolved; when it was first found; for a distance or a height, its two ends; and
`{ through: true, crosses: true, was }`: `through` for something thin gone right through, whose value is its thickness,
`crosses` for two open surfaces that cross, in a check of distances (their value is 0),
`was` the status a resolved one has again when it is found again, resolved only because the check
asked something else (a higher limit). What a clash
has not is `0` or `""`, and left out at the end of the list. In saved views and `start`,
`clash: { check, a, b }` is the clash looked at, by its check's `id` and its elements' keys; a view
without it ends the look at one.

Once a density was typed, those of the materials in the scene are saved in
`<script id="pb-densities" type="application/json">`: `{ version: 1, values: { "<material>": kg per m³ } }`,
the guessed ones too. They win over the ones kept in the browser that opens the file. With **Work out the
mass from densities** off the block has `on: false` too (and is there without values when none was typed); a saved page without it opens with that on.

Areas are saved in `<script id="pb-areas" type="application/json">`:
`{ version: 2, active, by, split, near, types: [{ id, name, colour, transparency, off, min }], areas: [{ id, type, on, part, p, n, c, cut, also, shape, by, split, not, under }] }`.
A type's `colour` is `#rrggbb`, `transparency` how much shows through it (percent, 1 to 90; left out: solid), `off` is there when its areas are not shown, `min` when openings
smaller than that many m² are not deducted from them; `active` is the type clicks mark.
`by` is `"elements"` when clicks mark the part of a face that other elements leave, and `near` how far
from a face those may stand (metres; left out: 0.01). An area is `on` an Element (its key) and, when it
was marked on a Part, `part` is that Part's Zone (`""`: the rest of the Element; `null`: the whole Element). `p` is the point clicked,
`n` the way the face looks there, and `c` the middle of the Element's box, all in the file's own
coordinates, metres; `p` becomes another point of the area when the model changed and the one
clicked is covered, cut out or in another piece. The face is not saved: the page finds it again from the point, also straight in
front of or behind it. When a newer version has the Element somewhere else, `p`, `n`, `c`, `also` and the lines of `cut` are
rewritten to go along with it, so they always say where the Element is in the file they are saved with; an end of a line that
reached the edge of the face goes on to that where it is farther away, and so does a side of a shape from edge to edge. `cut`
is there when the face was cut by lines: `[{ points: [[x, y, z], ...], closed, along? }]` (`along` as in the lines of a zone), in the file's own
coordinates; the area is then the piece of the face that `p` is in (`viewer/src/facecut.js`). `also`
is there when the area is in several pieces: an opening or a slot that came with a newer version cut that piece in two or more, or, without `cut`, the part of the face that is marked (up to the elements, or on a Part) or a curved side, or a shape drawn across a wall left it on both sides of something: a point in each of the others, which are the
area's too. An
area's `by` is `"elements"` when it is the part of the face, around `p`, that the elements against it and the other bodies of its own
leave (`viewer/src/covered.js`), worked out again each time (in a file of `version` 3 or less its own bodies did not count: the card says which areas changed); its `cut` lines then divide that part.
`shape` is true when those lines are shapes drawn on the face, of which only the insides were marked.
`split`, for the file, is true when the Zones divide what is marked, and for an area when they divide
it (`viewer/src/zonecut.js`), worked out again each time too; `not` then lists the Zones (`""`: none)
whose piece was taken off. `under` lists the areas (their ids) that came over it: what they mark of its face is theirs, the rest
stays its. Of two on one face that say nothing of each other a full face goes first, then what lines or shapes cut out of the
full face, then parts by elements, those cut by lines before whole ones, else the first in the list. In a file of `version` 1
two areas could count the same m²; read now they count it once, and one with nothing left gives its own numbers that add up to
those that have its m². In one of `version` 1 or 2 each piece of a slightly curved top was a face of its own; read now such a top is one face (`viewer/src/gentle.js`), the areas
on its other pieces are `under` what was drawn there, and the card says which changed. An area is named by its Element's or Part's key and its own id, `<Element key>#a1`,
in views and in `pb-params`; a piece of a split one by its Part's: `<Element key>~z2#a1`.

Export to Excel (`viewer/src/ownfile.js`) writes a workbook with the sheet **Own parameters**: a
title, a line on how to fill it in, then `Name | Kind | Unit | Values | Format`, one row per
parameter (Kind as Text, Number, Yes / No, List of values or Date; a list's values separated by
`;`, or one per line when a value has a `;`; a date's format as `dd.mm.yyyy` and so on). It can be
written by hand too: the columns in any order, kinds and formats in words or examples. With values,
the sheet **Values** has `Element key | Unique ID | Element ID | File | <parameter> ...` (File only with several files in the scene; a number's header
with its unit, `Pour (m³)`), one row per element, part or area in the scene with a value: numbers as
numbers, dates in their format, yes/no as Yes or No; and the sheet **Zones** has `Zone | <parameter> ...`,
the zones by name, when any has a value. A workbook with a sheet that has Name and Kind columns
is taken as own parameters; any other as a table of values.

Elements are named by their **Element key** (`viewer/src/keys.js`): the file's entry in the page
and the element's own ID, `m1/<UniqueId>` for a Revit element, `m1/L<link instance id>/<UniqueId>`
for an element of a linked model, `m1/<GlobalId>` for IFC, `m1/id:<number>` when it has no ID,
and `#2`, `#3`… after an ID met again in the same file. An element a view names that is not in
the scene is skipped; removing a file takes its elements out of the views. Pages saved by earlier builds
(up to December 9, 2026) have `version: 1` views that name elements by their index across the files;
they open with the viewer saved inside them.

The .glb inside the page (gzip + base64 in `<script id="model-glb" data-encoding="gzip-base64">`)
uses the prototype's layout: a root node with the export info in `extras`, one node per category,
and one node per element. Each element has its metadata in `extras` (`id, uniqueId, category,
family, type, level, mark, comments, volume_m3, materials, params, paramNumbers, typeRef`, plus
`link` and `linkInstanceId` for linked elements). `volume_m3` is the element's solids', a rebar
element's its *Reinforcement Volume*. `materials` are those of the faces drawn;
`materialVolumes` (`{ "<material>": m³ }`) is how much of the element is of each, as Revit counts
it from its solids or its layers, those inside too: written for an element drawn in several
materials, or a wall, floor, roof or ceiling made of others than it shows, never for rebar; `"Default"` is what has no
material. Exports made before December 23, 2026 don't have it. `level` is the element's; of a beam its
*Reference Level*, of a stair, its runs and its landings the stair's *Base Level*. Exports made before December 30, 2026
have none for these: the viewer takes a beam's and a stair's from `params` (English names), runs and landings stay without. `params` hold Revit's display text;
`paramNumbers` the exact value of each number parameter, in the unit of its text
(`"Area": "86 m²"` next to `"Area": 86.3712`), rounded to 10 significant digits. Type
parameters are stored once per type, in the root's `extras.types`:
`types[typeRef] = { params, numbers }` (files exported before this have `typeParams` and
`typeParamNumbers` on every element; the viewer reads both).

Each element node has its own origin: its `translation` (or `matrix` for a turned family
instance), and positions relative to it, so float32 positions keep sub-micrometre precision
however far an element is from the model's centre. A family instance's positions are its
family's own geometry, the same numbers for every instance of the type, and elements with
identical geometry share one glTF mesh (a steel hall with 27,000 bolts, nuts and plates: 9
meshes; its file went from 16 MB to 2 MB). Mirrored and scaled instances are stored as they
stand. Coordinates are metres, Y up, recentred:
`revit_m = (x + o.x, −z + o.y, y + o.z)` for a point `(x, y, z)` after its node's transform,
with `o = revitOffsetMetres` (not rounded). When the project has
shared coordinates, the root `extras` also hold `sharedCoordinates` (`location`, `origin`,
`basisX`, `basisY`, `basisZ`): `shared = origin + revit_m.x·basisX + revit_m.y·basisY + revit_m.z·basisZ`.

**Several files.** A page can hold more than one model. The first stays in
`<script id="model-glb">`; the others follow it as `<script data-model data-key="m2">` (same
packing). Every model tag has a `data-key` once the page holds more than one, and a block in
front of them says what they are:
`<script id="pb-models" type="application/json">{ version: 1, scene, models: [{ key, name, move, rotate, pivot, placement }] }`.
`scene` is the frame the scene is in (`document, view, exportedAt, source, revitOffsetMetres,
sharedCoordinates` of the first file at the time), so a saved page keeps its coordinates even
after its first file was taken out; `move` is a file's manual move in metres, in the scene's
survey coordinates when the file is placed by them, else in the scene's Revit axes; `rotate`
(degrees, anticlockwise seen from above) and `pivot` (`[x, y]`, in the same coordinates) are
there only for a rotated file: it turns about the vertical through `pivot`, then moves by
`move`. `placement` (`survey` or `own`) is there only for a drawing whose survey switch was
changed in Files. A plain export (one file, not moved, under its document's name) has no block; its
entry is `m1`. In saved views and
`start`, `files: { hidden: [keys] }` lists the files hidden with their eye, and
`axes: { off: [keys] }` the alignment axes switched off, each named `m2:<alignment name>`
(`m2:<name>#<IFC line number>` when a file has two of the same name), which a newer IFC of the
same model keeps.

**IFC models** (a measure other than a length, an area, a volume, a mass or an angle is in the
file's own unit, in its text and its number) use the same layout: a root node, one node per IFC class, one per element (an
element made of several placed geometries has one child node per part). The root `extras` hold
`source: "IFC"`, `schema`, `application`, `document`, `revitOffsetMetres` (where web-ifc's
recentred model goes back to the file's own coordinates), `sharedCoordinates` when the file has
them (`from`: `IfcMapConversion` or `Revit IFC export`), `types` (`{ name, class, params,
numbers }` per type object) and `spatial`: `{ roots, nodes: { id: [class, name, childIds,
elementIds] } }`, the spatial structure and assemblies by IFC id, for the tree, and
`alignments`: `[{ id, name, station, length, points, along }]`, each axis as a polyline in the
model's glTF frame (`points`, x y z flat, 0.1 mm) with each point's distance along the
horizontal (`along`) and the station at the start. `withoutShape` is there when no shape could be made of some elements:
`[{ category, name, uniqueId, why? }]`, `why` `"lines"` for one the file has only lines of; `bodiesMissing`, the same without `why`,
when some elements miss one of their bodies. An element's
`extras`: `id` (its IFC line number), `uniqueId` (GlobalId), `category` (IFC class), `name`,
`type`, `level` (its storey or other spatial container), `materials`, `typeRef`, `params`
(`"IFC.Name"`, `"IFC.Tag"` …, and `"Pset.Property"` for every property and quantity, as text in
SI units), `paramNumbers` (the same keys, numbers in SI), `volume_m3` and `volumeSource`
(`IFC` or `computed`).

**The IFC engine** is in every page, in front of the viewer's code: an HTML comment with its
licence (MPL-2.0) and where its source is, then `<script id="ifc-engine-js">` (the worker:
web-ifc and the converter, `viewer/src/ifc/`) and `<script id="ifc-engine-wasm">`, both
gzip + base64. They are only unpacked when an IFC is added.

**Drawings** (.dwg, .dxf, `viewer/src/dwg/`) become the same .glb, with `source: "DWG"`, `format`
(`dwg` or `dxf`), `drawingUnits` (the drawing's own, or `unitless`), `unitScale` (metres per
drawing unit), `unitless` (what a drawing without units was read in), `revitOffsetMetres` (the
drawing coordinates of the model's origin: the middle one of its elements, each way, rounded to
the metre, so a shape left far away does not move it), `layers` (`[{ name, rgb, on, frozen, elements }]`), `skipped` (`{ kind: count }`: what
was left out) and `notes` (`[text]`) on the root; `sharedCoordinates` (`from` saying why) when
the drawing is placed by survey coordinates: the identity, or for a geolocation of a local grid
where that puts it (heights stay the drawing's). Category nodes are the layers. An element
has `id` (the handle), `uniqueId` (the handle; for a Civil 3D object's part, the handle and its
layer: `"1A2B:C-DTM Triangulation"`), `category` (the layer), `type` (the kind), `family` (the
block, or "Civil 3D" and the like), `block`, `params` (`Drawing.Block`, `Drawing.Length`,
`Drawing.Elevation`, `Attributes.<TAG>`, `<property set>.<property>`), `paramNumbers`, `hidden` (true on a layer switched
off or frozen), and `volume_m3` with `volumeSource: "computed"` for an element of closed 3D
solids, or `noVolume`, why it has none (a face that could not be read), and `noSurface`, why it has no Surface (a face left out). Lines are glTF primitives of mode `LINES` (1), points of mode `POINTS` (0), with no
normals; lines with a spline in them have the points that only draw it last, and `extras.curve` on their primitive, how many ends and
corners come before those; a material for AutoCAD's colour 7 has `extras.foreground`. A drawing's .glb is written
compactly: all positions in one buffer view (stride 12) and all indices in another, an element's
node moved by `translation`, and bounds as the shortest float32 decimals. **The drawing engine**
follows the IFC engine in every page: an HTML comment with its licence (MIT), then
`<script id="dwg-engine-js">` (the worker: acad-ts and the converter, gzip + base64, the licence
also inside it, and earcut's, ISC), unpacked only when a drawing is added.

## Checklist in Revit

- [x] Revit 2025, "Test model 3js", view "Export": 185 elements (Roofs 54, Generic Models 44,
      Structural Rebar 39, Floors 26, Walls 18, Structural Framing 3, one DWG), 23 materials,
      2.45 M triangles, 50 MB, 4 s. The 142 elements it shares with the prototype export match
      it exactly (positions, names, materials, volumes).
- [ ] The original "Most Voisavljevica" model: 178 elements (Floors 26, Generic Models 44,
      Roofs 54, Walls 54), about 22 materials; element 843064 = Walls / "Obloga od Kulira" /
      about 8.53 m³ / level "Nula".
- [ ] Revit 2023 (the .NET 4.8 DLL).
- [ ] Hide a category in the view, export again: those elements are gone.
- [x] A model with a loaded link: the link's elements are exported with the link name (Revit 2025,
      Autodesk's samples; a link inside a link too, and one placed twice: every element keeps a key
      of its own).
- [ ] Rebar: a bar's Volume in the page is its *Reinforcement Volume* in Revit, and the Mass of all
      bars in Quantities is that of a reinforcement schedule; single bars, sets of varying lengths,
      an area and a path reinforcement, a rebar container.
- [ ] A large model: the time and size are reported, and Cancel works.
- [ ] Rebuild the DLL while Revit is open, then export again: no locked file.

## Known limits

- View colour overrides and filter colours are not exported; colours come from materials.
  **Colour** in the browser can colour by any parameter instead.
- Element IDs of linked models belong to the link document, so they are left out of
  Copy filtered IDs.
- Very large models (several million triangles) make big files. Leave out rebar, or export
  a view with a section box. After an export the button lists the ten elements with the most
  triangles, with a link that selects each in Revit.
- The volume comes from the element's solids, or else the Revit volume parameter. Rebar is
  the exception: Revit draws a bar with its *Model Bar Diameter*, with the ribs in it, so its
  solids are too much. Bars, sets of bars (of varying lengths too), the bars of an area or path
  reinforcement and rebar containers have Revit's *Reinforcement Volume* (length × the section of
  the *Bar Diameter*), and their mass, a zone's totals and Quantities follow from it. Fabric sheets
  have no such value in Revit and keep the volume of their wires as drawn; couplers that of their
  solids, and so does an area or path reinforcement that Revit keeps without bars of its own. **Pages exported before December 26, 2026 have too much rebar** (32% for a bar of 20 mm
  drawn with 23): export them again, opening them in a newer viewer does not change their numbers.
- A face with a damaged point is left out of the export, with a warning that names its element.
- Cut faces are open, not filled: you look into the cut elements.
- Drawings: text, hatches and dimensions are not read yet. Property sets were worked out from one
  drawing (Civil 3D, 2018 format): one with a yes/no value, or kept otherwise, is left out and
  named. Automatic properties, which Civil 3D works out when it shows them, are not in the file. A 3D solid's spline face that ACIS
  keeps only by how it was made (a loft, a sweep), with no B-spline near it, is left out and
  counted, and that solid has no volume and no Surface, and says so. Of these kinds only lofts have been seen in a real drawing. A geolocation given only in latitude and longitude does
  not place the drawing (Files says so). The shapes of a Civil 3D object are what Civil 3D saved
  with it: a surface with a contour style comes as contours. A drawing acad-ts cannot open can go through the ODA File Converter
  (DWG to DXF) first.
- IFC: the geometry is web-ifc's reading of the file. Elements it cannot make a shape for
  (some complex booleans, unusual curve types) are left out (Files says which), and an IFC without
  `IfcMapConversion` that was not exported on shared coordinates may need moving by hand.
- An IFC is held in the browser's memory while it converts: above about 1 GB a PC browser may
  give up. A phone may give up far sooner: open it on a PC and Save file instead.
- No 2D section drawing (Dalux's "2D cut").
- The spatial index, the elements' surfaces and the lighter versions are made in the first seconds
  after the model shows; until then clicks on very heavy models are slower, a zone round one takes a
  second or two more, and the full geometry is drawn.
- Thin parts far away (rebar seen from across a bridge) are drawn with their lighter versions
  and may look a little thinner than at full detail.
