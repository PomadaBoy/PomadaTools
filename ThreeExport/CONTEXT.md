# PB Viewer

The 3D viewer used by Export 3D HTML and by the standalone PB Viewer. It is one page that shows our Revit exports and IFC files together, so they can be looked at, filtered, coloured and measured, and their quantities taken off.

## Language

### The scene

**File**:
One model loaded into the scene: a Revit export, an IFC file or a Drawing. No two have the same name: a second "Bridge" is "Bridge (2)".
_Avoid_: model (for one file), document

**Element**:
One Revit element, IFC product or entity of a Drawing in a File (a Civil 3D object once for each Layer its parts are drawn on). It is the thing that gets clicked, filtered, coloured and counted.
_Avoid_: object, node, item

**Drawing**:
A .dwg or .dxf File, from AutoCAD, Civil 3D or another CAD program. Its entities are lines, meshes, points and blocks; a Civil 3D object comes as the shapes Civil 3D saved with it (its proxy graphics), as its style drew it, without its own data.
_Avoid_: DWG (one of its two formats), plan, sheet

**Layer**:
A Drawing's layer: the Category of the Elements on it. A Layer switched off or frozen in the Drawing starts Hidden.
_Avoid_: level (a storey), category (for a Drawing)

**Version**:
A later export of the same model as a File. Replace puts it into the File's entry, and its Elements are matched to the old ones by Element key: kept, new, or no longer there. The Versions before are kept until the page closes, and go back one at a time.
_Avoid_: revision, update

**Displacement**:
How an Element stands in a newer Version against the one before: how far it moved and how much it turned, whatever else changed. No File says it; it is worked out from the Element's points. Areas go along with it, and back when the Version before is put back. One that was changed in the same Version too is told by the corners it still has: the turn that brings the most of them onto its corners now, the smallest one where two do. Where nothing tells how an Element was turned, or another turn does it as well, that is said.
_Avoid_: move, placement (of a File in the Scene, by hand)

**Taken out**:
A File removed from the scene that can still be put back, as it was, until the page closes. Its entry stays reserved and saved views keep its Elements, but Save file writes only the Files in the scene.
_Avoid_: deleted, closed

**Element key**:
The name that saved views and other saved data use for an Element. It is the File's entry in the page plus the Element's own ID: its Revit UniqueId (after the link instance, for an Element of a linked model), its IFC GlobalId, or a Drawing entity's handle (with the Layer, for a Civil 3D object's part). The key stays the same when the File is replaced by a newer version.
_Avoid_: index, element number, id

**Zone**:
A piece of space that divides Elements into Parts, like Revit's Parts: a box, a band between two heights, a segment between planes along a line, a band between two stations of an alignment axis (cut square to it, so a curved one on a curve), or a piece cut out by lines drawn on an Element. It divides every Element it crosses, or only its own Elements, chosen when it is made: the Element drawn on, those selected, those shown; unless another is chosen, those selected, else those shown when the filter, Hide, Isolate or a File switched off left some out (not the Hidden ones, not the Ghosts). An Element wholly inside a Zone is not cut, but counts for it. Where Zones overlap, the one higher in the list wins. An Element that reaches less than 1 mm into a Zone, or past it, is not cut by it: it stays whole on the side it is on. A Zone can have values of Own parameters, which what is in it takes: a number that adds up (kg, m³) is all of the Zone's, shared by volume. Its totals are the Volume, Area, Surface and Mass of all that is in it, and any other number that adds up.

**Sketch**:
Lines drawn on one flat face of an Element, as Revit's Divide Parts draws them: straight lines across the face, or closing a shape on it; a line that stops short of the face's edge is carried on to it. Each piece of the face between the lines becomes a Zone that cuts straight through, square to that face. A closed shape is a Zone as drawn, also where it goes past the face; the face outside it is a piece where the shape cut into it. A sketch can also be drawn in the open, on the level of the grid, on no Element: there only closed shapes make Zones. Only the lines divide (one from corner to corner too): what sticks out past the face's own edges, a skewed end or a chamfer, goes with the piece it is part of. That holds for the Element drawn on; any other Element is cut where the Zones end, the face's outer edges too. A hole of the face on the border of pieces is divided among them by the lines, which run on across it, and one inside a piece is that piece's; the m² of the face leave it out. The order the lines are drawn in does not matter. A sketch divides the selected Elements, else those shown when some are left out, else the Element drawn on (in the open: every Element its Zones cross). Which it is can be chosen before Finish: this Element, the selected (clicks add more), those shown, or all; for all of its Zones alike. A Zone that then crosses none of them is said, as it is for every kind of Zone. While drawing, the face shows a grid along its own axes (the way its straight edges run most), a line snaps along or square to the face's edges, the lines drawn and those axes, a length can be typed, and a rectangle is drawn by two corners. A line can be picked from an edge at an offset, or from a Drawing's line laid on the plane (a closed one a shape; or every closed line on its Layer at once), and moved, its distance typed, or deleted before Finish. After Finish, each piece's Zone is labelled on the face with its name and its area, its length or its volume, and the sketch can be edited: Finish then cuts again, and a Zone whose piece stays mostly the same (over half of each in the other) stays that Zone.

**Part**:
The piece of an Element inside one Zone, or what is left of a cut Element outside every Zone (a Part with no Zone). Like a Revit Part, it has its own Look and its own values; isolating its Element isolates it too, and hiding its Element hides it, so an Element stays Hidden when a Zone cuts it. A value set on the Part wins; without one it shows its Zone's value, then its Element's: its share of a number that adds up (kg, t, m³, m², m), all of any other. Its share of the Element's volume is measured exactly. The Element's numbers that add up (volume, area, mass, a length along it) are shared by that share and marked so; its other values (a thickness, a height, the texts) are the Element's. An Element whose shape is not closed is shared by surface area.
_Avoid_: piece, fragment

**Area**:
A whole face of an Element (or of a Part) marked to be measured, for formwork, paint and the like. It is an item of its own beside the Elements: it has its own Look, its own values of Own parameters, and numbers (net area, openings, gross area, perimeter). It is Hidden, isolated and moved with what it lies on, but does not take over its Element's parameter values. A curved side is one face. So is a top or an underside that is only slightly curved (a bridge deck, a road, a ramp with a crossfall that changes), whichever spot of it is clicked; its m² are the real ones, as it slopes, and lines, shapes, Elements and Zones divide it as they do a flat face, straight down. What has an edge in it, as a crown has, is a face on each side of that. Openings are the holes in the face and, on a wall, its doors, those that covered spots frame too; the net area leaves them out, all but those smaller than its Area type's limit. One face can have an Area of each Area type. A flat Area is the full face or, cut by elements, only the part of it (the one clicked) up to the Elements of any File that stand against the face, or go through it: walls, slabs, beams, columns, not doors, furniture or pipes, and Hidden ones too; the other bodies of its own Element do so as well (a pier's footing under the pier); a spot they cover with the part going on at both sides of it (a beam's end, a column) is taken off as an opening is, by the same limit, but counted on its own as Covered by elements: it is no opening of the face. Where the faces of two Elements, or of two bodies of one, lie in one plane, the Area marked first, of those of its type, keeps what they share; so it does where one lies on a Part and another on all of its Element: no part of a face counts twice for an Area type. A full face takes the place of others only in what it marks itself: what they have beside that, or in a Zone its own piece was taken off in, stays theirs. So does any Area that comes over a part of another (a piece cut by lines made the full face, a shape drawn on the full face, one whole again): it has what it marks, the other the rest, on all sides of it. It is cut anew when a File changes; one whose clicked spot is covered or cut out then goes on as what is left of it. When a newer Version has its Element somewhere else it goes along, its lines and shapes too, turned as the Element is; a line that went to the edge, or a shape from one edge to another, goes on to it when that is farther away then, and a shape with an opening in it then is what is left of it. A flat Area can also be cut by lines, drawn as a Sketch's: each piece becomes an Area of its own, with the type and values of the one cut (of a number that adds up its share, by m²), and the lines can be edited later; with no lines left it is one whole face again. An opening that comes with a newer Version and cuts such a piece, a shape, or the part of the face that is marked in two leaves it one Area, with both pieces; so does a slot that leaves the whole Element in two halves, on a curved side too. Or only a piece of a flat face is marked, by a closed shape drawn on it: the Area is what of the face is inside the shape. Shapes drawn again leave every Area on the face that they do not change as it is, the rest of the face too when that is one. An Area can be split at the Zones: it is then a piece for each Zone it is in (and one for what is in none), each an item with its own Look, values and numbers, on the Part it lies on; the pieces add up to the Area and follow the Zones when those change; a value set on the whole Area shows on the pieces without one of their own. When its face is no longer there (the Element changed, its Zone was removed) the Area is kept but not counted, until the face is back or it is removed.
_Avoid_: surface, region, painted face; Part (for a piece of an Area: a Part is of an Element)

**Area type**:
What Areas are for: Formwork, Paint, or any other the user adds. It gives its Areas their name, colour and transparency, and switches them on and off together. It can have a limit for openings: one smaller than it (each by the size of the whole opening, also where a line or a Zone divides it) is not deducted; without a limit every opening is.
_Avoid_: area category, layer, paint

**Surface**:
The whole outside of an Element's shape, m², worked out: every face, top, bottom and sides, but not the faces its own solids have against each other. A Part's leaves its cut faces out, so the Parts add up to their Element. Unknown when a face of a drawing's solid could not be read.
_Avoid_: area (what the File gives for a slab, a wall or a roof; beams and columns have none); Area (a face marked to be measured)

**Mass**:
What an Element weighs, kg: the mass its File gives, or one set as an Own parameter called Mass; else its volume by the Density of its material, of several by how much there is of each (a Revit export says it, the layers inside a wall or a slab too). Unknown when it has no volume, its material no Density, or several materials whose share can't be told, and when working it out from densities is switched off in Settings: then only a given one counts.
_Avoid_: weight (only as the unit in Settings)

**Density**:
What a cubic metre of a material weighs, kg/m³: guessed from the material's name until one is set in Settings. Those set are kept in the browser and in a saved file; the file's win.

**Parts visibility**:
The switch that shows the Parts, the original Elements, or both, as in Revit.
_Avoid_: part mode

**Own parameter**:
A parameter added in the viewer, not in any File: text, a number with an optional unit, yes/no, one of a list of values, or a date (a day, or only a month and year). Every Element of every File has it, empty until a value is set. Its name differs from every parameter the Files carry. Values belong to Elements, Parts, Areas and Zones, not to Views: every View shows the same values. An Element wholly inside a Zone shows the Zone's value when it has none of its own. A number that adds up counts once: an Element's is shared by its Parts, a Zone's by what is in it, a split Area's by its pieces, one cut by lines leaves each of its pieces a share to keep, and one that is the full face has the sum of those it takes the place of, and any Area that comes over a part of another the share of the m² it took. A shape drawn again keeps its own; what it has less then, or all of one taken away, goes to the Area that has those m² now. Save file keeps them by Element key, so they follow an Element into a newer Version.
_Avoid_: custom parameter, user parameter, added parameter

### Where things are

**Scene coordinates**:
The one space every File is placed in, set by the first File. A point has the same coordinates whichever File it is on, and positions are given in them (in Survey coordinates when the scene has those). ΔX ΔY ΔZ of a distance are along the project's axes, those of the first File, also when the scene has Survey coordinates.
_Avoid_: world, model coordinates

**Survey coordinates**:
East, North and height on the survey grid. Files that have them are placed by them, so the same point on two Files gets the same numbers.
_Avoid_: shared coordinates (Revit's name for them), project coordinates

**As built**:
Where an Element really is. Measurements are always taken as built, so measuring an exploded model gives the same numbers.
_Avoid_: original, unexploded

**Drawn**:
Where an Element is shown now: as built, moved by Explode.
_Avoid_: displayed, exploded position

**Units**:
How the lengths, areas, volumes and weights the viewer measures or works out are written, and what a length typed is read in, chosen in Settings and kept in the browser. Positions stay in metres, stations as 1+260, and a parameter's value as its File writes it. How a number itself is typed and written (a point, no thousands) is no choice: it is the same everywhere (README, Numbers).
_Avoid_: project units (Revit's, set in the model; these are the reader's)

### How elements look

**Look**:
How one Element is drawn right now: Hidden, Ghost or shown, the colour it has (and its Transparency), and whether it is Highlighted.
_Avoid_: visibility, display, state

**Hidden**:
Not drawn, on purpose: by Hide, by Hide matching, or because its File is switched off. A Hidden Element stays Hidden when the Ghost cube is on.

**Left out**:
Not part of what is being looked at: outside the filter, isolated away, or in an unticked colour legend row. It is Hidden, or a Ghost when the Ghost cube is on.

**Ghost**:
Drawn faint grey and see-through. A Ghost cannot be clicked.
_Avoid_: transparent (glass is transparent too), halftone

**Ghost cube**:
The switch that draws Left out Elements as Ghosts instead of hiding them. It also turns Elements with no value for the colour from grey into Ghosts.

**Transparency**:
How much shows through an Element's colour by parameter, from 0 % (solid) to 90 %, as Revit's Surface Transparency: picked for a value of the colour legend with its colour. Unlike a Ghost it keeps its colour and can still be clicked and measured.
_Avoid_: opacity (the other way round), see-through (for this setting; Highlighted and Ghosts are see-through too)

**Highlighted**:
Tinted blue over whatever colour the Element has, and see-through, so what is behind or inside it shows: the Selection, or the Elements of the take-off row clicked last.
_Avoid_: marked

**Look order**:
When several things decide an Element's Look, the first one in this list wins: Hidden, Ghost, Highlighted, clash or issue colour, colour by parameter (with its Transparency), own colour. While a Clash is looked at, its two Elements show whatever hid them or left them out, and everything else that shows is a Ghost, whether the Ghost cube is on or not; Areas are Hidden, or one on either of the two would cover its colour.

### Clashes

**Clash check**:
A question asked of the scene and kept under a name: the Elements of side A against those of side B, what counts, and from what limit. A side is a File (or a linked model in it, or all Files) with all of its categories or some; or Elements selected or isolated by hand; or what is shown when it is chosen: by the filter, without what is hidden by hand, so an Element that comes with a newer version is on it too; one cut by the Zones is on it, whole, when any of its Parts is shown. The same File on both sides checks it in itself. It can leave out by hand two categories against each other, or, against everything, a type (by its name, in every category) or one Element: their Clashes are set aside, neither listed nor counted, and are back as they were once put back. It can be run again, after a File is replaced or moved.
_Avoid_: test (Navisworks' word), rule

**Clash**:
Two Elements that a Clash check found, one for each pair however many places they meet at. It has the worst of what was measured, the point where that is, a status and a note. What only touches is no Overlap, but it is a Distance of 0.
_Avoid_: collision, interference, issue (BCF's word)

**Overlap**:
What a Clash check measures by default: how far one of the two Elements goes into the other, at the deepest point found. A beam's end 20 mm in a wall is 20 mm; a pipe through a wall is as deep as the middle of the wall. For a pipe and a wall that is not the length of the pipe inside, nor the volume they share. Something too thin to be that deep still overlaps when the other goes right through it, or all of it lies in the other: moving one of them by the limit does not free it. Then its thickness is told ("through 7 mm").
_Avoid_: hard clash, penetration

**Distance** (of a Clash):
The shortest way between the two Elements, for those nearer than the limit: a Gap, or none when they Touch (less than half a millimetre: two faces on each other are a hair apart by rounding), or how deep they Overlap. The list shows any of the three, or not.
_Avoid_: soft clash, clearance

**Free height**:
The least height between two Elements straight up from one to the other, where one is over the other in plan: a bridge over a road or the terrain. Elements beside each other have none.
_Avoid_: headroom, vertical distance

**Status** (of a Clash):
New (found for the first time, or again after it was resolved), Active (found before too), Accepted (it may stay: set by hand, kept from run to run), Resolved (no longer found). A Clash of a File taken out keeps its status until the File is back.

### Clicking on the model

**Click mode**:
What a click on the model does: Select (the default), Measure, Click faces (marks Areas), Pick points (to place a File), or for a Zone: Pick a line (two points, or an alignment axis, to split along), Sketch (draws on a face; for an Area too), and Edit box (its arrows move, a click does nothing). One at a time: starting one ends the other, as closing the card it is from does, with × or its button on the rail (lines drawn, changed or deleted, a box changed, or another choice of what they cut, that would be lost are asked about first), and Select comes back when it ends. Escape first closes what lies over the view (the Import preview, the colour picker, a menu, Settings), then goes to the one that is on; with Select on it closes a Zone's values, then clears the Selection. Dragging a cut arrow works in every Click mode, and so do Align to a face and Fit to an element from its prompt (the next click is theirs, Escape leaves them).
_Avoid_: tool (the toolbar's Filter, Colour… are tools that do not change what a click does), input mode

**Selection**:
The Elements selected: one with a click, or several with Ctrl+click (Shift+click takes one out). The one picked last is the current one: Properties shows its parameters, a bubble at the clicked point has Hide, Isolate and Cut, and a right-click on the model opens the same at the pointer instead (the bubble back once that menu closes). Hide, Isolate and Cut act on the whole Selection, and a View keeps it. The view turns about the Selection's middle.
_Avoid_: picked elements, selection set (Navisworks' word for Elements kept under a name, which the roadmap has)

### Views

**View**:
A named way of looking at the scene that the viewer remembers: the camera, Explode, the filter, the Ghost cube, colour by parameter, the Elements hidden and isolated by hand, Parts visibility, the cuts, the measurements, the Selection, the Clash looked at, the Files and axes switched off, and the Quantities table. Save file writes the Views and opens on what was shown when it was saved.
_Avoid_: viewpoint (BCF's word, for an issue's view), bookmark, scene

**Whole model**:
The View with nothing filtered, coloured, hidden by hand, cut, exploded or measured and no Clash looked at, fitted on the screen. The Files and axes switched off stay off: which ones to look at is a choice of its own, like a link's visibility in Revit.
_Avoid_: home, reset
