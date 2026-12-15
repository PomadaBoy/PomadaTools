# -*- coding: utf-8 -*-
__title__ = "Points"
__doc__ = """Adaptive points: place them where you click, or project them onto surfaces.
- Place points: Revit's own adaptive placement (you see the point, all snaps work, also on DWGs in 3D); click as
  many as you like, Esc to finish. Each is a 'PB Point' (an adaptive point with a small cross, subcategory
  'PB Point', and its three planes, subcategory 'PB Point Planes', switched with 'Show Planes' in Properties)
  that stays fixed in space.
- Project points onto surfaces: select points or adaptive elements first (all their points), or click the points;
  then pick the surfaces (in this model or in a linked model) and Finish - or click whole elements whose faces
  you cannot click (e.g. long sweeps): all their faces and meshes are used. Vertical: straight up or down onto
  the highest surface there. Perpendicular: onto the nearest surface. The points are moved (one Undo).
The Revit work is done by PomadaPoints.dll (C#). Works in Revit 2023 and 2025."""

import os

import clr
clr.AddReference("System")
import System
from System.Collections.Generic import List

from pyrevit import revit, forms, script
from Autodesk.Revit.DB import ElementId, FilteredElementCollector, View3D, ViewPlan
from Autodesk.Revit.Exceptions import OperationCanceledException

from pomadaadaptive import find_adaptive_template

doc = revit.doc
uidoc = revit.uidoc
config = script.get_config()
TITLE = "Points"
HERE = os.path.dirname(__file__)
CACHE_KEY = "PomadaTools.PomadaPoints.Assembly"

PLACE = "Place points"
PROJECT = "Project points onto surfaces"
VERTICAL = "Vertical (straight up or down)"
PERPENDICULAR = "Perpendicular to the surface"
LINKED = "The surfaces are in a linked model"
WHOLE = "Click whole elements (all their faces), e.g. long sweeps"


def load_dll():
    """Loads PomadaPoints.dll from its bytes, so the file is never locked and can be rebuilt while Revit runs.
    Reuses the loaded copy until the file changes. Returns the C# classes by name."""
    version = int(__revit__.Application.VersionNumber)
    tfm = "net8.0-windows" if version >= 2025 else "net48"
    dll = os.path.join(HERE, "bin", tfm, "PomadaPoints.dll")
    if not os.path.isfile(dll):
        forms.alert("The DLL is missing:\n{}\n\nRun PomadaPoints\\build.ps1.".format(dll), title=TITLE,
                    exitscript=True)
    stamp = "{}|{}".format(dll, System.IO.File.GetLastWriteTimeUtc(dll).Ticks)
    cached = System.AppDomain.CurrentDomain.GetData(CACHE_KEY)
    if cached is not None and cached[0] == stamp:
        asm = cached[1]
    else:
        asm = System.Reflection.Assembly.Load(System.IO.File.ReadAllBytes(dll))
        System.AppDomain.CurrentDomain.SetData(CACHE_KEY, System.Array[System.Object]([stamp, asm]))
    # take the types from this exact assembly (clr.AddReference would merge every copy loaded this session)
    return dict((name, clr.GetPythonType(asm.GetType("PomadaPoints." + name, True)))
                for name in ("PointFamily", "AdaptivePoints", "Surface", "Projection"))


def select(ids):
    if ids:
        uidoc.Selection.SetElementIds(List[ElementId](list(ids)))


# ---------------- place ----------------

def place(cs):
    if not cs["PointFamily"].IsCurrent(doc):       # missing, or an older PB Point (without the planes)
        upgrade = cs["PointFamily"].Find(doc) is not None
        template = find_adaptive_template(doc.Application, config, TITLE)
        if not template:
            return
        try:
            cs["PointFamily"].Build(doc, template)
        except Exception as ex:
            forms.alert(u"Could not create the family 'PB Point':\n{}".format(ex), title=TITLE)
            return
        if upgrade:
            script.get_output().print_md(u"The family 'PB Point' was updated: every PB Point now has its planes "
                                         u"(instance parameter **Show Planes**).")
    symbol = cs["PointFamily"].Symbol(doc)
    with forms.WarningBar(title="Click to place points (all snaps work). Esc to finish"):
        result = cs["AdaptivePoints"].Place(uidoc, symbol)
    if not result.Points.Count:
        return
    select(result.Points)
    output = script.get_output()
    output.print_md(u"## Points: placed {} point(s) (selected)".format(result.Points.Count))
    if result.Freed:
        output.print_md(u"{} of them were placed on an element, a level or a work plane; they are now fixed in "
                        u"space, at the same spot.".format(result.Freed))


# ---------------- project ----------------

def a_3d_view():
    open3d = [doc.GetElement(v.ViewId) for v in uidoc.GetOpenUIViews()]
    open3d = [v for v in open3d if isinstance(v, View3D) and not v.IsTemplate]
    if open3d:
        return open3d[0]
    views = [v for v in FilteredElementCollector(doc).OfClass(View3D) if not v.IsTemplate]
    named = [v for v in views if v.Name.startswith("{3D")]
    return (named or views or [None])[0]


def project(cs):
    choice, switches = forms.CommandSwitchWindow.show(
        [VERTICAL, PERPENDICULAR], switches={LINKED: config.get_option("linked", False),
                                             WHOLE: config.get_option("whole", False)},
        message="Project the points onto surfaces:")
    if not choice:
        return
    linked = bool(switches.get(LINKED))
    whole = bool(switches.get(WHOLE))
    config.linked = linked
    config.whole = whole
    script.save_config()

    points = cs["AdaptivePoints"].SelectedPoints(uidoc)
    try:
        if not points.Count:
            with forms.WarningBar(title="Click the adaptive points to project (or a PB Point's cross), then Finish"):
                points = cs["AdaptivePoints"].PickPoints(uidoc)
        if not points.Count:
            return
        if isinstance(doc.ActiveView, ViewPlan):       # surfaces are easier to pick in 3D
            view3d = a_3d_view()
            if view3d is not None:
                uidoc.ActiveView = view3d
        if linked and whole:
            with forms.WarningBar(title="Click the elements in the linked model (all their faces are used), "
                                        "then Finish"):
                surfaces = cs["Surface"].PickLinked(uidoc, True)
        elif linked:
            with forms.WarningBar(title="Click the surfaces in the linked model (the face under the click is "
                                        "used), then Finish"):
                surfaces = cs["Surface"].PickLinked(uidoc, False)
        elif whole:
            with forms.WarningBar(title="Click the elements to project onto (all their faces are used), "
                                        "then Finish"):
                surfaces = cs["Surface"].PickElements(uidoc)
        else:
            with forms.WarningBar(title="Pick the surfaces to project onto, then Finish"):
                surfaces = cs["Surface"].Pick(uidoc)
    except OperationCanceledException:
        return
    if not surfaces.Count:
        return

    try:
        result = cs["Projection"].Project(doc, points, surfaces, choice == VERTICAL)
    except Exception as ex:
        forms.alert(u"Could not move the points:\n{}".format(ex), title=TITLE)
        return
    select(list(result.Moved) + list(result.AlreadyOn))
    report(result, len(points), choice)


def report(result, total, choice):
    output = script.get_output()
    output.print_md(u"## Points: projected {}".format(choice.split(" (")[0].lower()))
    output.print_md(u"**{}** of {} point(s) moved onto the surfaces (the longest move {:.1f} mm); they are "
                    u"selected.".format(result.Moved.Count, total, result.LongestMoveMm))
    if result.AlreadyOn.Count:
        output.print_md(u"{} point(s) were already on a surface.".format(result.AlreadyOn.Count))
    if result.Missed.Count:
        output.print_md(u"**{} point(s) have no picked surface {}**, so they stay where they are: {}".format(
            result.Missed.Count, "above or below them" if choice == VERTICAL else "in front of them",
            u", ".join(output.linkify(i) for i in result.Missed)))
    if result.Hosted.Count:
        output.print_md(u"**{} point(s) are hosted** on a face, a level or a work plane, and Revit does not let "
                        u"them be moved: {}".format(result.Hosted.Count,
                                                    u", ".join(output.linkify(i) for i in result.Hosted)))


def main():
    cs = load_dll()
    choice = forms.CommandSwitchWindow.show([PLACE, PROJECT], message="Adaptive points:")
    if choice == PLACE:
        place(cs)
    elif choice == PROJECT:
        project(cs)


main()
