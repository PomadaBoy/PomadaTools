# PomadaAlignments

The Revit code (C#) of the **Alignment Lines** button (`PBTools.tab\WIP.panel\AlignmentLines.pushbutton`).
It makes Revit lines from an alignment in a linked DWG, to use as paths for Generic Model sweeps and swept
blends. The button's `script.py` asks the questions and prints the report; this DLL does the rest:

- `Dwg`: reads every line and curve of the DWG in project coordinates, also inside blocks, and handles the
  clicks: the alignment, its start and end, and the places to split it.
- `Pieces` and `Paths`: the geometry. Lines and arcs stay exact; other curves become points less than 0.01 mm
  from the curve. Connected pieces on one layer are followed, and gaps up to 10 mm are closed. A place on the
  path is a station, measured in plan. These two files need no Revit, so they are unit-tested
  (`.\build.ps1 -Test`).
- `Builder`: makes the elements in one transaction (one Undo).

A Revit model line has to lie in one plane, a sweep takes several pieces as its path, and a swept blend takes
only one. So the button makes:

| | Level | With a slope |
|---|---|---|
| **Sweep** | the lines and arcs as they are | straight lines, at most 1 mm off |
| **Swept blend** | one line, arc or spline, at most 1 mm off | a thin helper bar whose top edge is the path (a line when it is straight) |

- A swept blend can't go round a corner, so the path is split at turns of more than 5 degrees.
- Transition curves come from Civil 3D as many short straight pieces. For a swept blend they become one smooth
  curve through all of their points.
- Heights are typed as the levels show them, with an even slope between the start and the end. The heights of
  the DWG can be kept instead. The profile (vertical curves) of a Civil 3D alignment is not in the DWG's lines.
- Revit only sees a Civil 3D alignment if its picture was saved in the DWG: set `PROXYGRAPHICS` to 1 in
  Civil 3D, save the drawing and reload the link.

## Build

```powershell
.\build.ps1
```

This builds `bin\net48` (Revit 2021-2024, against the 2021 API) and `bin\net8.0-windows`
(Revit 2025+), then copies both into the button. The Revit API comes from reference-only NuGet
packages; RevitAPI.dll is never shipped. The button loads the DLL from its bytes (`lib\pomadadll.py`), so you
can rebuild while Revit is open.
