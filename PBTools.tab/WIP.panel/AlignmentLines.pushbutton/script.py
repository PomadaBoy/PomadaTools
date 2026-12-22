# -*- coding: utf-8 -*-
__title__ = "Alignment\nLines"
__doc__ = """Makes Revit lines from an alignment in a linked DWG, to use as paths for Generic Model sweeps and swept
blends. Press it before you start Model In-Place, then pick the lines there with Pick Path.
1. Choose what the path is for:
   - Sweep: the lines and arcs as they are; with a slope, straight lines at most 1 mm off.
   - Swept blend (its path can only be one piece): one smooth curve at most 1 mm off; with a slope and a curve, a
     thin helper bar whose top edge is the path (Pick Path > Pick 3D Edges).
2. Click the alignment, near the end where it should start. Connected pieces on its layer are followed.
   Options: only a part (click its start and end), split it (e.g. at the piers), or take whole DWG layers.
3. Type the height at the start and at the end (an even slope), or keep the heights of the DWG.
The lines get the line style 'PB Alignment'. They are copies: later changes in the DWG do not move them, and
running it again never touches older lines. One Undo step.
Alignment not visible in the link? In Civil 3D set PROXYGRAPHICS to 1, save the drawing and reload the link.
The Revit work is done by PomadaAlignments.dll (C#). Works in Revit 2023 and 2025."""

import os

import clr
clr.AddReference("System")
import System
from System.Collections.Generic import List

from pyrevit import revit, forms, script
from Autodesk.Revit.DB import ElementId, FilteredElementCollector, Level, View3D
from Autodesk.Revit.Exceptions import OperationCanceledException

import pomadadll

doc = revit.doc
uidoc = revit.uidoc
config = script.get_config()
TITLE = "Alignment Lines"
FT = 0.3048

SWEEP = "Sweep"
BLEND = "Swept blend"
PART = "Only a part: click its start and end"
SPLIT = "Split it at places I click (e.g. piers)"
LAYERS = "Take whole DWG layers instead of clicking"
TYPE = "Type the heights"
MANY = 300                 # more separate lines than this on the chosen layers: ask first
NOT_VISIBLE = (u"If the alignment is not visible in the link: open the drawing in Civil 3D, set PROXYGRAPHICS to 1, "
               u"save it and reload the link.")


# ---------------- the alignment ----------------

def click_alignment(cs, part, split):
    """The clicked path (from the end nearer to the click) and the stations to split it at, or (None, None)."""
    with forms.WarningBar(title="Click the alignment in the DWG, near the end where it should START"):
        path = cs["Dwg"].ClickAlignment(uidoc, "Click the alignment, near its start")
    if path is None or not path.Pieces.Count:
        forms.alert(u"There is no line at that place.\n\n" + NOT_VISIBLE, title=TITLE)
        return None, None
    if part:
        with forms.WarningBar(title="Click where the part STARTS (Esc: use the whole alignment)"):
            a = cs["Dwg"].ClickStation(uidoc, path, "Click the start")
        if a >= 0:
            with forms.WarningBar(title="Click where the part ENDS (Esc: use the whole alignment)"):
                b = cs["Dwg"].ClickStation(uidoc, path, "Click the end")
            if b >= 0:
                if abs(b - a) * FT < 0.01:
                    forms.alert("The start and the end are at the same place.", title=TITLE)
                    return None, None
                path = path.Part(a, b)
    stations = List[System.Double]()
    while split:
        with forms.WarningBar(title="Click where to split it, e.g. at a pier - {} so far (Esc when done)".format(
                stations.Count)):
            s = cs["Dwg"].ClickStation(uidoc, path, "Click a place to split, Esc when done")
        if s < 0:
            break
        stations.Add(s)
    return path, stations


class LayerItem(forms.TemplateListItem):
    @property
    def name(self):
        return u"{}   ({} lines)".format(*self.item)


def layer_paths(cs, drawings):
    """The connected lines on the layers the user ticks."""
    if drawings.Count == 1:
        dwg = drawings[0]
    else:
        with forms.WarningBar(title="Click the DWG"):
            dwg = cs["Dwg"].ClickDrawing(uidoc, "Click the DWG")
    pieces = cs["Dwg"].Read(doc, dwg)
    layers = [tuple(x.split("\t")) for x in cs["Dwg"].Layers(pieces)]
    if not layers:
        forms.alert(u"This DWG has no lines that Revit can read.\n\n" + NOT_VISIBLE, title=TITLE)
        return None
    last = config.get_option("layers", [])
    picked = forms.SelectFromList.show([LayerItem(x, checked=x[0] in last) for x in layers], multiselect=True,
                                       title="DWG layers with lines", button_name="Use these layers")
    if not picked:
        return None
    config.layers = [x[0] for x in picked]
    script.save_config()
    paths = cs["Dwg"].OnLayers(pieces, List[System.String]([x[0] for x in picked]))
    if paths.Count > MANY and not forms.alert(
            "These layers hold {} separate lines. Make them all?".format(paths.Count), title=TITLE,
            yes=True, no=True):
        return None
    return paths


# ---------------- heights ----------------

def level_offset():
    """What to add to a height as the levels show it, to get the height in the model's own coordinates (feet)."""
    level = FilteredElementCollector(doc).OfClass(Level).FirstElement()
    return level.ProjectElevation - level.Elevation if level is not None else 0.0


def ask_height(prompt, default):
    """A height in feet from metres typed by the user, or None."""
    while True:
        text = forms.ask_for_string(default=default, prompt=prompt, title=TITLE)
        if text is None:
            return None
        try:
            return float(text.strip().replace(",", ".")) / FT
        except ValueError:
            forms.alert(u"'{}' is not a number. Type the height in metres, e.g. 39.350".format(text), title=TITLE)


def with_heights(paths, slope):
    """The paths at the heights the user wants, or None. slope: ask for the start and the end, else for one height."""
    off = level_offset()
    low, high = min(p.LowestZ for p in paths) - off, max(p.HighestZ for p in paths) - off
    dwg = u"{:.3f} m".format(low * FT) if (high - low) * FT < 0.0005 else \
        u"{:.3f} to {:.3f} m".format(low * FT, high * FT)
    keep = u"Keep the heights of the DWG ({})".format(dwg)
    choice = forms.CommandSwitchWindow.show([TYPE, keep], message="Heights:")
    if not choice:
        return None
    if choice == keep:
        return list(paths)
    default = config.get_option("height", "")
    if not default:
        level = getattr(doc.ActiveView, "GenLevel", None)
        default = "{:.3f}".format(level.Elevation * FT if level is not None else 0.0)
    z0 = ask_height("Height at the START, in metres (as the levels show it):" if slope else
                    "Height of the lines, in metres (as the levels show it):", default)
    if z0 is None:
        return None
    config.height = "{:.3f}".format(z0 * FT)
    script.save_config()
    z1 = z0
    if slope:
        z1 = ask_height("Height at the END, in metres (the same number: level):", config.height)
        if z1 is None:
            return None
    return [p.WithHeights(z0 + off, z1 + off) for p in paths]


# ---------------- report ----------------

def report(result, choice, off):
    output = script.get_output()
    parts = list(result.Parts)
    output.print_md(u"## Alignment Lines: {} path(s) for a {}".format(len(parts), choice.lower()))
    rows = []
    for i, p in enumerate(parts[:100]):
        rows.append([i + 1, "{:.3f}".format(p.Length * FT), "{:.3f}".format((p.StartZ - off) * FT),
                     "{:.3f}".format((p.EndZ - off) * FT),
                     p.Kind if p.Ids.Count == 1 else u"{} {}".format(p.Ids.Count, p.Kind),
                     "{:.2f}".format(p.DeviationMm), output.linkify(list(p.Ids)[:50], title="select")])
    output.print_table(rows, columns=["Path", "Length in plan (m)", "Start height (m)", "End height (m)", "Made as",
                                      "Most off the DWG line (mm)", ""])
    if len(parts) > 100:
        output.print_md(u"... and {} more.".format(len(parts) - 100))
    if result.CornerSplits:
        output.print_md(u"**{} corner(s):** a swept blend cannot go round a corner, so the alignment was split "
                        u"there.".format(result.CornerSplits))
    if result.Smoothed:
        output.print_md(u"{} short straight pieces of the DWG stand for a curve: the smooth curve goes through all "
                        u"their points.".format(result.Smoothed))
    if result.LargestGapMm > 0.1:
        output.print_md(u"The DWG lines did not quite meet: gaps of up to {:.1f} mm were closed.".format(
            result.LargestGapMm))
    output.print_md(u"**Next:** Model In-Place > Generic Models > {}, then **Pick Path**.".format(choice))
    if any(not p.IsHelper for p in parts):
        output.print_md(u"- Pick the lines (style 'PB Alignment', selected now).")
    if any(p.IsHelper for p in parts):
        output.print_md(u"- For a 'helper solid' use **Pick 3D Edges** in a 3D view and pick the **top edge** of the "
                        u"thin bar. You can delete the bar when the swept blend is finished.")
    if not isinstance(doc.ActiveView, View3D):
        output.print_md(u"Not visible in this view? They may be outside its height range: look in a 3D view.")


def main():
    if doc.IsFamilyDocument:
        forms.alert("Run this in the project: linked DWGs are there, and so is Model In-Place.", title=TITLE)
        return
    cs = pomadadll.load(os.path.dirname(__file__), "PomadaAlignments", ("Dwg", "Builder"),
                        doc.Application.VersionNumber, TITLE)
    drawings = cs["Dwg"].Drawings(doc)
    if not drawings.Count:
        forms.alert("There is no linked or imported DWG in this project.", title=TITLE)
        return

    choice, switches = forms.CommandSwitchWindow.show(
        [SWEEP, BLEND], message="The alignment is the path for a:",
        switches={PART: config.get_option("part", False), SPLIT: config.get_option("split", False),
                  LAYERS: config.get_option("whole_layers", False)})
    if not choice:
        return
    part, split, layers = [bool(switches.get(x)) for x in (PART, SPLIT, LAYERS)]
    config.part, config.split, config.whole_layers = part, split, layers
    script.save_config()

    stations = None
    try:
        if layers:
            paths = layer_paths(cs, drawings)
        else:
            path, stations = click_alignment(cs, part, split)
            paths = [path] if path is not None else None
    except OperationCanceledException:
        return
    if not paths:
        return
    paths = with_heights(paths, not layers)
    if not paths:
        return
    if stations is not None and stations.Count:
        paths = [x for p in paths for x in p.SplitAt(stations)]

    try:
        result = cs["Builder"].Build(doc, System.Array[type(paths[0])](paths), choice == BLEND)
    except Exception as ex:
        forms.alert(u"Could not make the lines:\n{}".format(ex), title=TITLE)
        return
    uidoc.Selection.SetElementIds(List[ElementId](list(result.Ids)))
    report(result, choice, level_offset())


main()
