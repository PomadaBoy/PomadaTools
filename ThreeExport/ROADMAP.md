# PB Viewer: roadmap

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
  - Undo: the old version is held until the page closes, one step back per file, through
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

## 1. Clash check

- Between two files (structure against architecture, a bridge against the terrain or a road),
  and inside one file.
- Hard clashes (solids that overlap by more than a tolerance) and clearance clashes (closer
  than a distance). The spatial index the viewer already builds for picking finds the
  candidate pairs; exact triangle tests decide.
- A list of clashes grouped by element pair or by element, each zooming to and isolating the
  two elements; status (new, active, resolved) kept in Save file.

## 2. BCF issues

- Issues on the model: a title, a description, a status, comments, and a viewpoint (camera,
  selected, hidden and coloured elements, cuts) that opens the view again.
- Import and export of BCF 2.1 and 3.0 (.bcfzip), so issues go to and from Revit, Solibri,
  BIMcollab and others. Elements are named by IFC GlobalId; our exports have Revit's UniqueId,
  which the IFC exporter turns into the same GlobalId.
- A clash (1.) can become an issue.

## 3. Parameters of our own

- Add parameters to elements, one by one or to a selection or a filter result: text, number,
  yes/no, a list of values.
- They work like any other: Filter, Colour by, Quantities, the inspect panel; kept in Save
  file, and exported with the issues where it fits.
- Kept by Element key (see CONTEXT.md), like saved views since December 9, 2026.

## 4. Cutting elements into zones (like Revit Parts)

- Zones drawn as boxes or between planes (a pour sequence, a segment of a deck, a level band),
  cutting the elements they cross into parts.
- Each part with its own volume and area, a zone parameter, and its share of the element's
  parameters, for quantities by zone.
- The cut is exact (the closed solids are split, not just hidden), so volumes add up to the
  element's.
- Parts behave as they do in Revit. Each part can be selected, hidden, isolated, filtered and
  coloured on its own, and has its own quantity parameters. A switch chooses Show Parts, Show
  Original or Show Both, and Show Parts is the default.

## 5. Converter .exe, only if needed

The browser opened a 600 MB IFC (40,000 elements) in about 16 s with 1.4 GB of memory, so a
separate converter is not needed now. If a file is too big for the browser, a portable
`PBConvert.exe file.ifc` (the same converter on Node, reading the file in pieces) would write
the saved page directly.

## 6. DWG and DWF files from Civil 3D

Asked for on December 10, 2026 (much of the work is in Civil 3D); its place in this order is
still to be decided. IFC can be exported from our own Civil 3D work, but many DWG and DWF files
come from others: the viewer has to open those files themselves.

- Open .dwg, .dwf and .dwfx files like an IFC: added to the scene, placed by their
  coordinates, with what they carry about each object.
- What was found (December 10, 2026), to check again before building:
  - DWG has no free reader whose licence fits. LibreDWG (a GNU project) reads DWG in the
    browser when built to WebAssembly (libredwg-web), but some drawings fail to open, and its
    GPL licence would cover the whole page. The Open Design Alliance's reader is paid.
    Autodesk's own translation runs in their cloud, so the file would leave the computer.
  - Civil 3D objects (corridors, surfaces, alignments, pipes) are its own kinds of objects:
    other programs see at most the shapes saved with them (proxy graphics), without their
    data.
  - DWFx is built on Microsoft's XPS, so its 2D sheets can be read. 3D in DWF and DWFx is
    Autodesk's W3D stream; the DWF Toolkit that reads it is under Autodesk's own licence, and
    no open reader for it turned up.
  - What already works: Civil 3D's IFC 4.3 extension (2024 and later) exports corridors
    (shapes as solids, links as surfaces), TIN surfaces, alignments, bridges and pipe
    networks, and PB Viewer opens IFC 4.3 with its alignments.
- To decide when we get to it: which Civil 3D objects are needed (surfaces, corridors,
  alignments, pipes, 2D linework), and which reader: libredwg-web (free, but GPL and not every
  drawing opens), the Open Design Alliance's (paid), or Autodesk's cloud translation (the file
  leaves the computer). Files from others need a reader; an export button in Civil 3D like
  Export 3D HTML in Revit, or the IFC 4.3 export, only covers our own drawings.

## Smaller things noted on the way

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
