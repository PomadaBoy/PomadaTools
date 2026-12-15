# PomadaPoints

The Revit code (C#) of the **Points** button (`PBTools.tab\WIP.panel\Points.pushbutton`).
The button's `script.py` asks what to do and prints the report; this DLL does the Revit work:

- `PointFamily`: finds or builds the one-point adaptive family **PB Point** from Revit's
  "Generic Model Adaptive" template. It keeps the global axes and has:
  - a small cross (100 mm each way) on the subcategory "PB Point";
  - the point's three planes as 300 x 300 mm transparent surfaces on "PB Point Planes", shown
    or hidden with the instance parameter **Show Planes**.

  The type parameter "PB Point Version" (now 2) shows which version is loaded. An older PB Point
  in a project is rebuilt and reloaded the next time you place points.
- `AdaptivePoints`: places PB Points with Revit's own adaptive placement, and makes points that
  Revit hosted on a face, level or work plane fixed in space. It also finds the points to
  project: the selection, or the points you click.
- `Surface`: picked faces, in this model or in a linked model, with their transforms. For a whole
  clicked element, such as a long sweep whose face can't be picked, it uses all of the element's
  faces and meshes.
- `MeshMath`: vertical and nearest-point projection onto mesh triangles. It needs no Revit, so it
  is unit-tested (`.\build.ps1 -Test`).
- `Projection`: moves the points vertically onto the highest surface, or perpendicular onto the
  nearest one, in one transaction (one Undo).

## Build

```powershell
.\build.ps1
```

This builds `bin\net48` (Revit 2021-2024, against the 2021 API) and `bin\net8.0-windows`
(Revit 2025+), then copies both into the button. The Revit API comes from reference-only NuGet
packages; RevitAPI.dll is never shipped. The button loads the DLL from its bytes, so you can rebuild
while Revit is open.
