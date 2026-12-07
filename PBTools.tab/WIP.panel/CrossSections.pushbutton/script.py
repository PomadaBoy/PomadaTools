# -*- coding: utf-8 -*-
__title__ = "Cross\nSections"
__doc__ = """Cross-section outlines of bridge elements (straight or curved), every X m or N sections, for the survey team.
1. Select the elements (deck, asphalt, kerbs, ...) or pick them, then click one near the START (section P01).
2. Choose 'every X m' or 'N sections', and square to the bridge or skewed like the ends.
The first and last sections follow the real end faces. Creates 3D model lines (one line style
'PB CS - <family>' per element), a new wireframe 3D view, and a DXF (state grid, real heights, metres, labels)
plus a point file for Civil 3D / survey software (PENZD, comma separated) and a report. Works in Revit 2023 and 2025."""

import datetime
import io
import math
import os

import clr
clr.AddReference("System")
from System.Collections.Generic import List

from pyrevit import revit, forms, script
from Autodesk.Revit.DB import (Arc, BooleanOperationsType, BooleanOperationsUtils, BuiltInCategory, CategoryType,
                               Color, CurveElement, CurveElementType, CurveLoop, DisplayStyle, Element, ElementId,
                               Ellipse, FailureProcessingResult, FailureSeverity, FamilyInstance,
                               FilteredElementCollector, GeometryCreationUtilities, GeometryInstance,
                               GraphicsStyleType, HermiteSpline, IFailuresPreprocessor, ImportInstance, Line, NurbSpline,
                               Options, Plane, PlanarFace, SketchPlane, Solid, Transaction, TransactionGroup, View,
                               View3D, ViewDetailLevel, ViewFamily, ViewFamilyType, ViewPlan, ViewSection, XYZ)
from Autodesk.Revit.UI.Selection import ISelectionFilter, ObjectType
from Autodesk.Revit.Exceptions import OperationCanceledException

from pomadadxf import DxfWriter, nearest_aci, ACI_RGB
from pomadasections import (centre_line, clockwise_from_top_left, crossing, dominant_direction, label_height,
                            long_direction, point_digits, point_id, readable_angle, section_label,
                            section_name, segment_distance, stations)

doc = revit.doc
uidoc = revit.uidoc
output = script.get_output()
TITLE = "Cross Sections"

FT = 0.3048                     # metres per foot (Revit works in feet)
INSET_M = 0.001                 # the end sections are cut this far inside the end faces
POINT_TOL_M = 0.001             # outline points closer than this are one point
ON_PLANE_FT = 0.0001            # a face is on the section plane when nearer than this (0.03 mm)
PRISM_FT = 0.1                  # thickness of the helper prisms that merge an element's pieces
EDGE_SAMPLE_M = 0.5             # edges are sampled this often to find the centre line
FIT_HALF_M = 10.0               # the centre line is smoothed over +- this
END_FACE_MIN_M2 = 0.005         # end faces smaller than this are ignored
END_FACE_TOL_M = 0.001          # an end face must pass this close to the outermost point
TEXT_HEIGHT_M = 0.5             # the largest label height; with close sections it is half the spacing
LABEL_CLEAR = 1.3               # labels closer than this many text heights move to the other side
STYLE_PREFIX = u"PB CS - "
VIEW_PREFIX = u"PB Cross Sections - "
LABEL_LAYER = u"PB CS - Labels"
BAD_NAME_CHARS = u'\\:{}[]|;<>?`~'
# colours of new line styles, as AutoCAD colour numbers: azure, orange, magenta, red, green, violet,
# rose, gold, blue, spring green, cyan, yellow
PALETTE = [150, 30, 210, 10, 90, 190, 230, 40, 170, 110, 130, 50]

XAML = """
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Cross Sections" Width="460" SizeToContent="Height"
        WindowStartupLocation="CenterScreen" ResizeMode="NoResize" ShowInTaskbar="False">
  <StackPanel Margin="14">
    <TextBlock x:Name="info_tb" TextWrapping="Wrap" Foreground="#555555" Margin="0,0,0,12"/>
    <TextBlock Text="Spacing" FontWeight="SemiBold" Margin="0,0,0,6"/>
    <RadioButton x:Name="every_rb" GroupName="mode" Margin="0,0,0,8" Checked="changed">
      <StackPanel Orientation="Horizontal">
        <TextBlock Text="A section every" VerticalAlignment="Center"/>
        <TextBox x:Name="every_tb" Width="70" Margin="8,0,6,0" Padding="2"
                 TextChanged="changed" GotFocus="every_focus"/>
        <TextBlock Text="m  (and always one at the end)" VerticalAlignment="Center"/>
      </StackPanel>
    </RadioButton>
    <RadioButton x:Name="count_rb" GroupName="mode" Checked="changed">
      <StackPanel Orientation="Horizontal">
        <TextBox x:Name="count_tb" Width="70" Margin="0,0,6,0" Padding="2"
                 TextChanged="changed" GotFocus="count_focus"/>
        <TextBlock Text="sections, equal gaps, first and last at the ends" VerticalAlignment="Center"/>
      </StackPanel>
    </RadioButton>
    <TextBlock x:Name="preview_tb" TextWrapping="Wrap" Margin="0,10,0,0"/>
    <TextBlock Text="Sections between the ends" FontWeight="SemiBold" Margin="0,14,0,6"/>
    <RadioButton x:Name="square_rb" GroupName="dir" Margin="0,0,0,6">
      <TextBlock TextWrapping="Wrap" Text="Square to the bridge (on a curved bridge they turn with the curve)"/>
    </RadioButton>
    <RadioButton x:Name="skew_rb" GroupName="dir">
      <TextBlock x:Name="skew_tb" TextWrapping="Wrap"
                 Text="Skewed like the ends (the angle turns evenly from the start face to the end face)"/>
    </RadioButton>
    <TextBlock x:Name="error_tb" TextWrapping="Wrap" Foreground="#C0392B" Margin="0,8,0,0"/>
    <StackPanel Orientation="Horizontal" HorizontalAlignment="Right" Margin="0,12,0,0">
      <Button Content="Create" Width="90" Margin="0,0,8,0" IsDefault="True" Click="ok_click"/>
      <Button Content="Cancel" Width="80" IsCancel="True"/>
    </StackPanel>
  </StackPanel>
</Window>
"""


# ---------------- small helpers ----------------

def id_int(eid):
    return eid.Value if hasattr(eid, "Value") else eid.IntegerValue


def ename(e):
    try:
        return e.Name
    except Exception:
        return Element.Name.__get__(e)


def clean_name(text):
    return u"".join(u"_" if c in BAD_NAME_CHARS else c for c in text).strip()


def element_label(e):
    if isinstance(e, FamilyInstance):
        return clean_name(e.Symbol.Family.Name)
    try:
        type_name = ename(doc.GetElement(e.GetTypeId()))
    except Exception:
        type_name = ename(e)
    return clean_name(u"{} {}".format(e.Category.Name, type_name).strip())


def safe_file_name(text):
    return u"".join(u"_" if c in u'\\/:*?"<>|' else c for c in text).strip()


def parse_number(text):
    try:
        return float(text.strip().replace(",", "."))
    except Exception:
        return None


def xyz_dot(p, d):
    return p.X * d.X + p.Y * d.Y + p.Z * d.Z


def flat(v):
    """The horizontal part of a vector, as a unit vector (None when it is vertical)."""
    h = XYZ(v.X, v.Y, 0.0)
    return h.Normalize() if h.GetLength() > 1e-9 else None


def turn(v, angle):
    """A horizontal vector turned about the vertical by angle (radians, anticlockwise from above)."""
    c, s = math.cos(angle), math.sin(angle)
    return XYZ(v.X * c - v.Y * s, v.X * s + v.Y * c, 0.0)


def angle_between(a, b):
    """Signed angle (radians) from horizontal a to horizontal b, anticlockwise from above."""
    return math.atan2(a.X * b.Y - a.Y * b.X, a.X * b.X + a.Y * b.Y)


# ---------------- selection ----------------

def is_candidate(e):
    if e is None or e.Category is None or isinstance(e, (CurveElement, ImportInstance, View)):
        return False
    return e.Category.CategoryType == CategoryType.Model


class CandidateFilter(ISelectionFilter):
    def AllowElement(self, e):
        return is_candidate(e)

    def AllowReference(self, ref, pt):
        return False


class ChosenFilter(ISelectionFilter):
    def __init__(self, ids):
        self.ids = set(id_int(i) for i in ids)

    def AllowElement(self, e):
        return id_int(e.Id) in self.ids

    def AllowReference(self, ref, pt):
        return True


def get_elements():
    chosen = [doc.GetElement(i) for i in uidoc.Selection.GetElementIds()]
    chosen = [e for e in chosen if is_candidate(e)]
    if chosen:
        return chosen
    try:
        refs = uidoc.Selection.PickObjects(ObjectType.Element, CandidateFilter(),
                                           "Select the bridge elements (deck, asphalt, kerbs, ...), then Finish")
    except OperationCanceledException:
        return []
    return [doc.GetElement(r.ElementId) for r in refs]


# ---------------- elements ----------------

def solids_of(e):
    opt = Options()
    opt.DetailLevel = ViewDetailLevel.Fine
    found = []

    def walk(geo):
        for g in geo:
            if isinstance(g, GeometryInstance):
                walk(g.GetInstanceGeometry())
            elif isinstance(g, Solid) and g.Volume > 1e-9 and g.Faces.Size > 0:
                found.append(g)

    geo = e.get_Geometry(opt)
    if geo is not None:
        walk(geo)
    return found


class Piece(object):
    """One solid of an element: its corner points and its box."""
    def __init__(self, solid):
        self.solid = solid
        self.points = []
        for edge in solid.Edges:
            self.points.extend(edge.Tessellate())
        xs = [p.X for p in self.points]
        ys = [p.Y for p in self.points]
        zs = [p.Z for p in self.points]
        self.corners = [XYZ(x, y, z) for x in (min(xs), max(xs)) for y in (min(ys), max(ys))
                        for z in (min(zs), max(zs))]

    def reaches(self, origin, n, tol=0.01):
        """True when the plane through origin with normal n may cut this piece."""
        o = xyz_dot(origin, n)
        ds = [xyz_dot(c, n) for c in self.corners]
        return min(ds) - tol <= o <= max(ds) + tol


class Part(object):
    """A selected element: its pieces, line style and outlines per section."""
    def __init__(self, e):
        self.element = e
        self.label = element_label(e)
        self.style_name = STYLE_PREFIX + self.label
        self.pieces = [Piece(s) for s in solids_of(e)]
        self.outlines = {}      # section index -> list of loops (each a list of Revit curves)
        self.style = None
        self.aci = 7


# ---------------- the bridge axis and the ends ----------------

class BridgeAxis(object):
    """The centre line of the selected elements in plan (curved or straight), at height 0."""
    def __init__(self, parts, d, lo, hi):
        self.d = d
        self.r = XYZ(d.Y, -d.X, 0.0)            # to the right of d
        self.lo, self.hi = lo, hi
        samples = []
        step = EDGE_SAMPLE_M / FT
        for part in parts:
            for pc in part.pieces:
                for edge in pc.solid.Edges:
                    c = edge.AsCurve()
                    n = max(1, int(c.Length / step))
                    for i in range(n + 1):
                        p = c.Evaluate(float(i) / n, True)
                        samples.append((xyz_dot(p, d), xyz_dot(p, self.r)))
        strip = min(2.0 / FT, max(0.5 / FT, (hi - lo) / 300.0))
        self.centre, self.width = centre_line(samples, lo, hi, strip, FIT_HALF_M / FT)

    def point(self, s):
        a = self.centre.a(s)
        return XYZ(self.d.X * s + self.r.X * a, self.d.Y * s + self.r.Y * a, 0.0)

    def tangent(self, s):
        k = self.centre.slope(s)
        return XYZ(self.d.X + self.r.X * k, self.d.Y + self.r.Y * k, 0.0).Normalize()

    def meets(self, origin, n):
        """Where (s) the axis crosses the vertical plane through origin with horizontal normal n."""
        span = self.hi - self.lo
        o = XYZ(origin.X, origin.Y, 0.0)
        return crossing(lambda s: xyz_dot(self.point(s) - o, n), self.lo - 0.5 * span, self.hi + 0.5 * span,
                        steps=400)

    def length(self, s):
        return self.centre.length(s)

    def s_at(self, length):
        span = self.hi - self.lo
        return self.centre.s_at(length, self.lo - 0.5 * span, self.hi + 0.5 * span)


class End(object):
    """One end of the bridge: the plane the end section is parallel to.
    origin: a point of that plane; out: its normal pointing away from the bridge (may be tilted);
    flat_out: the same, horizontal; face: True when it is a real end face."""
    def __init__(self, origin, out, face):
        self.origin, self.out, self.face = origin, out, face
        self.flat_out = flat(out)
        self.s = None
        self.skew = 0.0          # radians, from the axis direction to the section direction


def find_end(parts, axis, at_start):
    """The end face at the start or the end: among the flat faces through the outermost point that look
    away from the bridge (not the top or bottom), the biggest. None when there is none."""
    sign = 1.0 if at_start else -1.0
    d = axis.d
    tip = None
    for part in parts:
        for pc in part.pieces:
            for p in pc.points:
                v = sign * xyz_dot(p, d)
                if tip is None or v < tip[0]:
                    tip = (v, p)
    tip = tip[1]
    s_tip = xyz_dot(tip, d)
    away = axis.tangent(s_tip).Negate() if at_start else axis.tangent(s_tip)
    best = None
    for part in parts:
        for pc in part.pieces:
            for f in pc.solid.Faces:
                if not isinstance(f, PlanarFace):
                    continue
                n = f.FaceNormal
                if abs(n.Z) > 0.5:                               # a top or bottom face
                    continue
                h = flat(n)
                if h is None or xyz_dot(h, away) < 0.34:          # not looking away from the bridge (70 deg)
                    continue
                if f.Area * FT * FT < END_FACE_MIN_M2:
                    continue
                if abs(xyz_dot(tip - f.Origin, n)) > END_FACE_TOL_M / FT:
                    continue
                if best is None or f.Area > best.Area:
                    best = f
    if best is None:
        return None
    return End(best.Origin, best.FaceNormal, True)


def square_end(parts, axis, at_start):
    """No end face: a plane square to the axis through the outermost point."""
    s_end = axis.lo if at_start else axis.hi
    t = axis.tangent(s_end)
    away = t.Negate() if at_start else t
    far = max((p for part in parts for pc in part.pieces for p in pc.points), key=lambda p: xyz_dot(p, away))
    return End(far, away, False)


def make_ends(parts, axis):
    ends = []
    for at_start in (True, False):
        e = find_end(parts, axis, at_start) or square_end(parts, axis, at_start)
        e.s = axis.meets(e.origin, e.flat_out)
        if e.s is None:                                  # the plane misses the axis: square instead
            e = square_end(parts, axis, at_start)
            e.s = axis.meets(e.origin, e.flat_out)
        forward = e.flat_out.Negate() if at_start else e.flat_out
        e.skew = angle_between(axis.tangent(e.s), forward)
        ends.append(e)
    return ends


class Section(object):
    """One cut: a plane through origin with normal n (pointing towards the end), dist from the start."""
    def __init__(self, k, dist_m, origin, n, skew):
        self.k, self.dist, self.origin, self.n, self.skew = k, dist_m, origin, n, skew
        self.flat_n = flat(n)


def make_sections(axis, ends, dists, skewed):
    """The end sections parallel to the end faces (INSET_M inside); the others on the axis, square to it
    or turned evenly from the start skew to the end skew."""
    start, end = ends
    t0 = axis.length(start.s)
    total = axis.length(end.s) - t0
    out = []
    for k, dist in enumerate(dists):
        if k == 0 or k == len(dists) - 1:
            e = start if k == 0 else end
            forward = e.out.Negate() if k == 0 else e.out      # the normal always points towards the end
            origin = e.origin - e.out.Multiply(INSET_M / FT)   # inside the element
            s = axis.meets(origin, flat(forward))
            dist_here = (axis.length(s) - t0) * FT if s is not None else dist
            out.append(Section(k, dist_here, origin, forward, e.skew))
            continue
        s = axis.s_at(t0 + dist / FT)
        skew = start.skew + (end.skew - start.skew) * (dist / (total * FT)) if skewed else 0.0
        n = turn(axis.tangent(s), skew)
        out.append(Section(k, dist, axis.point(s), n, skew))
    return out, total * FT


# ---------------- cutting ----------------

def faces_on_plane(solid, n, origin):
    out = []
    for f in solid.Faces:
        if isinstance(f, PlanarFace) and abs(f.FaceNormal.DotProduct(n)) > 0.9999 \
                and abs((f.Origin - origin).DotProduct(n)) < ON_PLANE_FT:
            out.append(f)
    return out


def loop_key(loop):
    pts = sorted((round(c.GetEndPoint(0).X, 4), round(c.GetEndPoint(0).Y, 4), round(c.GetEndPoint(0).Z, 4))
                 for c in loop)
    return tuple(pts)


def merge_faces(faces, n, origin, notes):
    """One element's cut faces at one section, merged into one outline (pieces joined)."""
    if len(faces) == 1:
        return [list(loop) for loop in faces[0].GetEdgesAsCurveLoops()]
    try:
        union = None
        for f in faces:
            loops = List[CurveLoop](f.GetEdgesAsCurveLoops())
            prism = GeometryCreationUtilities.CreateExtrusionGeometry(loops, n, PRISM_FT)
            union = prism if union is None else BooleanOperationsUtils.ExecuteBooleanOperation(
                union, prism, BooleanOperationsType.Union)
        merged = faces_on_plane(union, n, origin)
        if merged:
            return [list(loop) for f in merged for loop in f.GetEdgesAsCurveLoops()]
    except Exception:
        pass
    notes["merge_fallback"] = notes.get("merge_fallback", 0) + 1
    loops, seen = [], set()
    for f in faces:
        for loop in f.GetEdgesAsCurveLoops():
            key = loop_key(loop)
            if key not in seen:
                seen.add(key)
                loops.append(list(loop))
    return loops


def cut_part(part, sec, notes):
    plane = Plane.CreateByNormalAndOrigin(sec.n, sec.origin)
    faces = []
    for pc in part.pieces:
        if not pc.reaches(sec.origin, sec.n):
            continue
        try:
            kept = BooleanOperationsUtils.CutWithHalfSpace(pc.solid, plane)
        except Exception:
            notes["cut_failed"] = notes.get("cut_failed", 0) + 1
            continue
        if kept is not None and kept.Volume > 1e-12:
            faces.extend(faces_on_plane(kept, sec.n, sec.origin))
    if not faces:
        return []
    return merge_faces(faces, sec.n, sec.origin, notes)


# ---------------- the window ----------------

class SpacingWindow(forms.WPFWindow):
    def __init__(self, length_m, cfg, info, skew_text):
        forms.WPFWindow.__init__(self, XAML, literal_string=True)
        self.length_m = length_m
        self.result = None
        self.info_tb.Text = info
        self.skew_tb.Text = skew_text
        self.every_tb.Text = cfg.get_option("every", "5.00")
        self.count_tb.Text = cfg.get_option("count", "11")
        if cfg.get_option("mode", "every") == "count":
            self.count_rb.IsChecked = True
        else:
            self.every_rb.IsChecked = True
        if cfg.get_option("direction", "square") == "skewed":
            self.skew_rb.IsChecked = True
        else:
            self.square_rb.IsChecked = True
        self.changed(None, None)

    def every_focus(self, sender, args):
        self.every_rb.IsChecked = True

    def count_focus(self, sender, args):
        self.count_rb.IsChecked = True

    def read(self):
        if self.count_rb.IsChecked:
            n = parse_number(self.count_tb.Text)
            if n is None or n != int(n) or n < 2:
                return None, "Type a whole number of sections, 2 or more."
            if n > 2000:
                return None, "That is too many sections."
            return ("count", int(n)), ""
        v = parse_number(self.every_tb.Text)
        if v is None or v <= 0:
            return None, "Type the distance in metres, for example 5 or 2.5."
        if self.length_m / v > 2000:
            return None, "That distance is too small for this bridge."
        return ("every", v), ""

    def changed(self, sender, args):
        if not hasattr(self, "length_m"):
            return
        choice, error = self.read()
        self.error_tb.Text = error
        if choice is None:
            self.preview_tb.Text = ""
            return
        mode, value = choice
        try:
            st = stations(self.length_m, every=value if mode == "every" else None,
                          count=value if mode == "count" else None, inset=INSET_M)
        except ValueError as ex:
            self.error_tb.Text = str(ex)
            self.preview_tb.Text = ""
            return
        shown = [u"{:.2f}".format(s) for s in st]
        if len(shown) > 7:
            shown = shown[:4] + [u"..."] + shown[-2:]
        self.preview_tb.Text = u"{} sections at {} m".format(len(st), u", ".join(shown))

    def ok_click(self, sender, args):
        choice, error = self.read()
        if choice is None:
            self.error_tb.Text = error
            return
        self.result = choice + ("skewed" if self.skew_rb.IsChecked else "square",)
        self.Close()


# ---------------- line styles and view ----------------

def lines_category():
    return doc.Settings.Categories.get_Item(BuiltInCategory.OST_Lines)


def existing_styles():
    return dict((s.Name, s) for s in lines_category().SubCategories)


def make_styles(parts):
    """One line style per element label. Existing styles keep their colour; new ones get the next free one."""
    subs = existing_styles()
    used = set(nearest_aci((s.LineColor.Red, s.LineColor.Green, s.LineColor.Blue))
               for n, s in subs.items() if n.startswith(STYLE_PREFIX) and s.LineColor.IsValid)
    free = [a for a in PALETTE if a not in used] or PALETTE[:]
    k = 0
    for part in parts:
        sub = subs.get(part.style_name)
        if sub is None:
            aci = free[k % len(free)]
            k += 1
            sub = doc.Settings.Categories.NewSubcategory(lines_category(), part.style_name)
            r, g, b = ACI_RGB[aci]
            sub.LineColor = Color(r, g, b)
            sub.SetLineWeight(1, GraphicsStyleType.Projection)
            subs[part.style_name] = sub
        part.style = sub.GetGraphicsStyle(GraphicsStyleType.Projection)
        c = sub.LineColor
        part.aci = nearest_aci((c.Red, c.Green, c.Blue)) if c.IsValid else 7


def old_lines(parts):
    subs = existing_styles()
    style_ids = set()
    for part in parts:
        sub = subs.get(part.style_name)
        if sub is not None:
            style_ids.add(id_int(sub.GetGraphicsStyle(GraphicsStyleType.Projection).Id))
    found = []
    if style_ids:
        for c in FilteredElementCollector(doc).OfClass(CurveElement):
            if c.CurveElementType == CurveElementType.ModelCurve and id_int(c.LineStyle.Id) in style_ids:
                found.append(c)
    return found


def delete_old(lines, view_prefix, notes):
    plane_ids = [c.SketchPlane.Id for c in lines if c.SketchPlane is not None]
    doc.Delete(List[ElementId]([c.Id for c in lines]))
    # the sketch planes of the old lines, when nothing else uses them any more
    done = set()
    for pid in plane_ids:
        if id_int(pid) in done:
            continue
        done.add(id_int(pid))
        sp = doc.GetElement(pid)
        if sp is None:
            continue
        try:
            if all(id_int(x) == id_int(pid) for x in sp.GetDependentElements(None)):
                doc.Delete(pid)
        except Exception:
            pass
    active = id_int(doc.ActiveView.Id)
    old_views = [v for v in FilteredElementCollector(doc).OfClass(View3D)
                 if not v.IsTemplate and v.Name.startswith(view_prefix)]
    for v in old_views:
        if id_int(v.Id) == active:
            notes["view_kept"] = v.Name
        else:
            doc.Delete(v.Id)


def unique_view_name(base):
    names = set(v.Name for v in FilteredElementCollector(doc).OfClass(View))
    if base not in names:
        return base
    k = 2
    while u"{} ({})".format(base, k) in names:
        k += 1
    return u"{} ({})".format(base, k)


def make_view(name, keep_ids):
    vft = [t for t in FilteredElementCollector(doc).OfClass(ViewFamilyType)
           if t.ViewFamily == ViewFamily.ThreeDimensional][0]
    view = View3D.CreateIsometric(doc, vft.Id)
    view.Name = unique_view_name(name)
    view.DisplayStyle = DisplayStyle.Wireframe
    view.DetailLevel = ViewDetailLevel.Fine
    ids = List[ElementId](keep_ids)
    try:
        view.IsolateElementsTemporary(ids)
        view.ConvertTemporaryHideIsolateToPermanent()
    except Exception:
        doc.Regenerate()
        keep = set(id_int(i) for i in keep_ids)
        hide = [e.Id for e in FilteredElementCollector(doc, view.Id).WhereElementIsNotElementType()
                if e.CanBeHidden(view) and id_int(e.Id) not in keep]
        if hide:
            view.HideElements(List[ElementId](hide))
    return view


# ---------------- output files ----------------

class Shared(object):
    """Revit internal coordinates (feet) to the shared coordinates (state grid, heights) in metres."""
    def __init__(self):
        self.t = doc.ActiveProjectLocation.GetTotalTransform().Inverse

    def p(self, xyz):
        q = self.t.OfPoint(xyz)
        return (q.X * FT, q.Y * FT, q.Z * FT)

    def v(self, xyz):
        q = self.t.OfVector(xyz)
        return (q.X, q.Y, q.Z)


def curve_to_dxf(w, layer, c, sh, n, notes):
    if isinstance(c, Line):
        w.line(layer, sh.p(c.GetEndPoint(0)), sh.p(c.GetEndPoint(1)))
    elif isinstance(c, Arc):
        if not c.IsBound or c.Length >= 2 * math.pi * c.Radius - 1e-9:
            w.circle(layer, sh.p(c.Center), c.Radius * FT, sh.v(c.Normal))
        else:
            w.arc(layer, sh.p(c.Center), c.Radius * FT, sh.v(c.Normal), sh.p(c.GetEndPoint(0)),
                  sh.p(c.GetEndPoint(1)), sh.p(c.Evaluate(0.5, True)))
    elif isinstance(c, Ellipse) and c.IsBound:
        t0, t1 = c.GetEndParameter(0), c.GetEndParameter(1)
        if c.RadiusX >= c.RadiusY:
            major, ratio = c.XDirection.Multiply(c.RadiusX), c.RadiusY / c.RadiusX
        else:
            major, ratio = c.YDirection.Multiply(c.RadiusY), c.RadiusX / c.RadiusY
            t0, t1 = t0 - math.pi / 2, t1 - math.pi / 2
        mv = sh.v(major)
        w.ellipse(layer, sh.p(c.Center), (mv[0] * FT, mv[1] * FT, mv[2] * FT),
                  sh.v(c.XDirection.CrossProduct(c.YDirection)), ratio, t0, t1)
    elif isinstance(c, (NurbSpline, HermiteSpline)):
        ns = c if isinstance(c, NurbSpline) else NurbSpline.Create(c)
        weights = list(ns.Weights) if ns.isRational else None
        w.spline(layer, ns.Degree, [sh.p(p) for p in ns.CtrlPoints], list(ns.Knots), weights,
                 normal=sh.v(n))
    else:
        pts = c.Tessellate()
        for a, b in zip(pts, list(pts)[1:]):
            w.line(layer, sh.p(a), sh.p(b))
        notes["tessellated"] = notes.get("tessellated", 0) + 1


def csv_field(v):
    v = u"{}".format(v)
    if u"," in v or u'"' in v:
        v = u'"' + v.replace(u'"', u'""') + u'"'
    return v


def right_of(sec):
    return XYZ(sec.flat_n.Y, -sec.flat_n.X, 0.0)


def outline_points(loop, sec):
    """Corner points of one outline, clockwise as seen from the start, from the top-left corner."""
    right = right_of(sec)
    pts = [c.GetEndPoint(0) for c in loop]
    flat_pts = [(xyz_dot(p, right) * FT, p.Z * FT) for p in pts]
    keep, prev = [], None
    for k, f in enumerate(flat_pts):
        if prev is None or math.hypot(f[0] - prev[0], f[1] - prev[1]) >= POINT_TOL_M:
            keep.append(k)
            prev = f
    if len(keep) > 1 and math.hypot(flat_pts[keep[0]][0] - flat_pts[keep[-1]][0],
                                    flat_pts[keep[0]][1] - flat_pts[keep[-1]][1]) < POINT_TOL_M:
        keep.pop()
    order = clockwise_from_top_left([flat_pts[k] for k in keep])
    return [pts[keep[k]] for k in order]


def ordered_loops(loops, sec):
    """Outer outlines left to right, each followed by the holes inside it."""
    right = right_of(sec)
    boxes = []
    for loop in loops:
        xs = [xyz_dot(c.GetEndPoint(0), right) for c in loop]
        zs = [c.GetEndPoint(0).Z for c in loop]
        boxes.append((min(xs), max(xs), min(zs), max(zs)))

    def inside(a, b):
        return a != b and boxes[a][0] >= boxes[b][0] and boxes[a][1] <= boxes[b][1] \
            and boxes[a][2] >= boxes[b][2] and boxes[a][3] <= boxes[b][3]

    idx = range(len(loops))
    outers = sorted([i for i in idx if not any(inside(i, j) for j in idx)], key=lambda i: boxes[i][0])
    out = []
    for o in outers:
        out.append(loops[o])
        holes = sorted([i for i in idx if inside(i, o) and i not in outers], key=lambda i: boxes[i][0])
        out.extend(loops[h] for h in holes)
    return out


def label_spot(sec, pts, side, gap_ft):
    """A label just outside one edge of a section (side -1 left, +1 right as seen from the start), along the
    section's line: (anchor in plan, unit direction away from the bridge)."""
    out = right_of(sec).Multiply(side)
    o = XYZ(sec.origin.X, sec.origin.Y, 0.0)
    u = max(xyz_dot(p, out) for p in pts) - xyz_dot(o, out) + gap_ft
    return o + out.Multiply(u), out


def place_labels(w, layer, labels, total, height, sh):
    """Flat labels at the top of each section, outside the left edge, or the right edge when the left one would
    sit on another label (end sections at an angle, a short last gap). The regular sections go first."""
    h_ft = height / FT
    placed = []                                     # (start, end) of each label in plan, feet

    def clearance(a, b):
        reach = 2.0 * math.hypot(b[0] - a[0], b[1] - a[1]) + LABEL_CLEAR * h_ft     # farther starts cannot touch
        return min([segment_distance(a, b, c, d) for c, d in placed
                    if abs(c[0] - a[0]) < reach and abs(c[1] - a[1]) < reach] or [1e9])

    ends = (0, total - 1)
    order = [x for x in labels if x[0].k not in ends] + [x for x in labels if x[0].k in ends]
    for sec, pts in order:
        text = section_label(sec.k, total, sec.dist)
        long_ft = len(text) * h_ft                  # a generous width for the label
        best = None
        for side in (-1, 1):
            at, out = label_spot(sec, pts, side, h_ft)
            a, b = (at.X, at.Y), (at.X + out.X * long_ft, at.Y + out.Y * long_ft)
            room = clearance(a, b)
            if best is None or (best[0] < LABEL_CLEAR * h_ft and room > best[0]):
                best = (room, at, out, a, b)
        _, at, out, a, b = best
        placed.append((a, b))
        ov = sh.v(out)
        angle, flipped = readable_angle(math.degrees(math.atan2(ov[1], ov[0])))
        w.text(layer, sh.p(XYZ(at.X, at.Y, max(p.Z for p in pts))), height, text, angle,
               "right" if flipped else "left")


def file_paths(path_dxf):
    base = os.path.splitext(path_dxf)[0]
    return base + u" - Points.csv", base + u" - Report.csv"


def write_files(path_dxf, parts, sections, sh, notes):
    """The DXF (lines, labels), the point file for Civil 3D and survey software (PENZD: number, E, N, H,
    description, comma separated, no header) and the report (the same points with their ID, section,
    distance and element, with a header). Returns (points path, report path, point count, label height)."""
    w = DxfWriter()
    layers = {}
    for part in parts:
        layers[part.style_name] = w.add_layer(part.style_name, part.aci)
    label_layer = w.add_layer(LABEL_LAYER, 7)
    total = len(sections)
    points, labels, counts = [], [], {}
    for sec in sections:
        all_pts = []
        for part in parts:
            loops = part.outlines.get(sec.k) or []
            for loop in loops:
                for c in loop:
                    curve_to_dxf(w, layers[part.style_name], c, sh, sec.n, notes)
            for loop in ordered_loops(loops, sec):
                for p in outline_points(loop, sec):
                    counts[sec.k] = counts.get(sec.k, 0) + 1
                    points.append((sec, part, p, counts[sec.k]))
                all_pts.extend(c.GetEndPoint(0) for c in loop)
        if all_pts:
            labels.append((sec, all_pts))
    height = label_height([sec.dist for sec in sections], largest=TEXT_HEIGHT_M)
    place_labels(w, label_layer, labels, total, height, sh)
    w.save(path_dxf)

    digits = point_digits(max(counts.values()) if counts else 0)
    point_rows = []
    report_rows = [u"No,Point,E,N,H,Section,Distance_m,Element"]
    for i, (sec, part, p, n) in enumerate(points):
        no = str(i + 1)                             # 1, 2, 3 ... (Civil 3D refused 337002 and the like)
        pid = point_id(sec.k, total, n, digits)
        enh = [u"{:.3f}".format(v) for v in sh.p(p)]
        point_rows.append(u",".join([no] + enh + [pid]))
        report_rows.append(u",".join([no, pid] + enh + [
            section_name(sec.k, total), u"{:.3f}".format(sec.dist),
            csv_field(u"{} [{}]".format(part.label, id_int(part.element.Id)))]))
    path_points, path_report = file_paths(path_dxf)
    with io.open(path_points, "w", encoding="ascii", newline="") as f:
        f.write(u"".join(r + u"\r\n" for r in point_rows))
    with io.open(path_report, "w", encoding="utf-8", newline="") as f:
        f.write(u"﻿" + u"".join(r + u"\r\n" for r in report_rows))   # the mark lets Excel read č, ć, š
    return path_points, path_report, len(point_rows), height


# ---------------- the steps ----------------

def prepare(elements):
    """The elements with solids (sorted by name), the ones without, and a rough bridge direction
    (sign not known yet)."""
    parts = [Part(e) for e in elements]
    skipped = [p for p in parts if not p.pieces]
    parts = sorted([p for p in parts if p.pieces], key=lambda p: (p.label.lower(), id_int(p.element.Id)))
    if not parts:
        return parts, skipped, None
    # the long side of the smallest rectangle around everything in plan, then the direction most of
    # the pieces (by volume) share, so curved approach pieces do not tilt it
    plan = [(p.X, p.Y) for part in parts for pc in part.pieces for p in pc.points]
    rough = long_direction(plan)[:2]
    votes = []
    for part in parts:
        for pc in part.pieces:
            try:
                votes.append((long_direction([(p.X, p.Y) for p in pc.points])[:2], pc.solid.Volume))
            except ValueError:
                pass
    ux, uy = dominant_direction(rough, votes)
    return parts, skipped, XYZ(ux, uy, 0.0)


def orient(parts, d, start_point):
    """Turn the direction so it runs from the end nearest start_point. Returns (d, lo, hi):
    the start and end of the elements along d, in feet."""
    vals = [xyz_dot(p, d) for part in parts for pc in part.pieces for p in pc.points]
    lo, hi = min(vals), max(vals)
    s0 = xyz_dot(start_point, d)
    if abs(s0 - lo) > abs(s0 - hi):
        d = d.Negate()
        lo, hi = -hi, -lo
    return d, lo, hi


def cut_all(parts, sections, notes, progress=None):
    """Every element at every section. progress(k, n) returns False to stop."""
    for sec in sections:
        for part in parts:
            loops = cut_part(part, sec, notes)
            if loops:
                part.outlines[sec.k] = loops
        if progress is not None and progress(sec.k + 1, len(sections)) is False:
            return False
    return True


def view_prefix_of(parts):
    labels = sorted(set(p.label for p in parts))
    sel_label = labels[0] if len(labels) == 1 else u"{} +{}".format(labels[0], len(labels) - 1)
    return VIEW_PREFIX + sel_label + u" - "


class QuietWarnings(IFailuresPreprocessor):
    """Revit warns 'Line is slightly off axis' for many exact section edges (a kerb face tilted a
    fraction of a degree); the lines are right, so the warnings are dropped and counted."""
    def __init__(self, notes):
        self.notes = notes

    def PreprocessFailures(self, accessor):
        for f in accessor.GetFailureMessages():
            if f.GetSeverity() == FailureSeverity.Warning:
                accessor.DeleteWarning(f)
                self.notes["warnings"] = self.notes.get("warnings", 0) + 1
        return FailureProcessingResult.Continue


def build_model(parts, sections, old, view_prefix, spacing, notes):
    """Old sections out, line styles, model lines and the view - one Undo step.
    Returns (created line ids, edges not drawn, the view)."""
    created, failed = [], 0
    tg = TransactionGroup(doc, TITLE)
    t = Transaction(doc, TITLE)
    quiet = QuietWarnings(notes)
    tg.Start()
    try:
        t.Start()
        opts = t.GetFailureHandlingOptions()
        opts.SetFailuresPreprocessor(quiet)
        t.SetFailureHandlingOptions(opts)
        if old:
            delete_old(old, view_prefix, notes)
        make_styles(parts)
        short = doc.Application.ShortCurveTolerance
        for sec in sections:
            loops_here = [(part, loop) for part in parts for loop in part.outlines.get(sec.k) or []]
            if not loops_here:
                continue
            sp = SketchPlane.Create(doc, Plane.CreateByNormalAndOrigin(sec.n, sec.origin))
            for part, loop in loops_here:
                for c in loop:
                    if c.Length < short:
                        failed += 1
                        continue
                    try:
                        mc = doc.Create.NewModelCurve(c, sp)
                        mc.LineStyle = part.style
                        created.append(mc.Id)
                    except Exception:
                        failed += 1
        view = make_view(view_prefix + spacing, [p.element.Id for p in parts] + created)
        t.Commit()
        tg.Assimilate()
    except Exception:
        if t.HasStarted() and not t.HasEnded():
            t.RollBack()
        tg.RollBack()
        raise
    return created, failed, view


def end_text(e):
    if not e.face:
        return u"no flat end face, square to the axis"
    return u"{:+.2f}° to square".format(math.degrees(e.skew))


# ---------------- main ----------------

def main():
    view = doc.ActiveView
    if not isinstance(view, (View3D, ViewPlan, ViewSection)):
        forms.alert("Open a 3D view, plan or section that shows the bridge elements.", title=TITLE)
        return
    elements = get_elements()
    if not elements:
        return
    parts, skipped, d = prepare(elements)
    if not parts:
        forms.alert("None of the selected elements has solid geometry.", title=TITLE)
        return

    ids = [p.element.Id for p in parts]
    try:
        ref = uidoc.Selection.PickObject(ObjectType.PointOnElement, ChosenFilter(ids),
                                         "Click one of the selected elements near the START of the bridge "
                                         "(section P01)")
    except OperationCanceledException:
        return
    d, lo, hi = orient(parts, d, ref.GlobalPoint)
    axis = BridgeAxis(parts, d, lo, hi)
    ends = make_ends(parts, axis)
    length_m = (axis.length(ends[1].s) - axis.length(ends[0].s)) * FT

    cfg = script.get_config()
    info = (u"{} element(s), {:.2f} m long along the axis, {:.2f} m wide, the axis turns {:.2f}°. "
            u"P01 is at the end you clicked.\nStart: {}.  End: {}.").format(
        len(parts), length_m, axis.width * FT, abs(axis.centre.turn_degrees()), end_text(ends[0]), end_text(ends[1]))
    if skipped:
        info += u"\nSkipped (no solid geometry): " + u", ".join(p.label for p in skipped)
    skew_text = (u"Skewed like the ends: the angle turns evenly from {:+.2f}° at the start to {:+.2f}° "
                 u"at the end").format(math.degrees(ends[0].skew), math.degrees(ends[1].skew))
    win = SpacingWindow(length_m, cfg, info, skew_text)
    win.ShowDialog()
    if not win.result:
        return
    mode, value, direction = win.result
    cfg.mode = mode
    cfg.direction = direction
    if mode == "every":
        cfg.every = u"{:.2f}".format(value)
        spacing = u"{:.2f} m".format(value)
        dists = stations(length_m, every=value, inset=INSET_M)
    else:
        cfg.count = str(value)
        spacing = u"{} sections".format(value)
        dists = stations(length_m, count=value, inset=INSET_M)
    if direction == "skewed":
        spacing += u" skewed"
    script.save_config()
    sections, _ = make_sections(axis, ends, dists, direction == "skewed")

    # replace the old sections of these elements?
    old = old_lines(parts)
    if old:
        if not forms.alert(u"These elements already have {} cross-section lines from an earlier run.\n\n"
                           u"Replace the old sections?".format(len(old)), title=TITLE,
                           sub_msg="Yes deletes the old lines and their view. No cancels.", yes=True, no=True):
            return

    # cut
    notes = {}
    with forms.ProgressBar(title="Cutting sections ({value} of {max_value})", cancellable=True) as pb:
        def progress(k, n):
            pb.update_progress(k, n)
            return not pb.cancelled
        if not cut_all(parts, sections, notes, progress):
            return
    view_prefix = view_prefix_of(parts)

    # the files: asked before the model changes, written after
    folder = os.path.dirname(doc.PathName) if doc.PathName else os.path.join(os.path.expanduser("~"), "Desktop")
    default = safe_file_name(u"{} - Cross Sections - {} - {}".format(
        doc.Title, spacing, datetime.date.today().isoformat())) + u".dxf"
    path_dxf = forms.save_file(file_ext="dxf", init_dir=folder, default_name=default, restore_dir=False,
                               title="Save the DXF, point file and report for the survey team (Cancel = no files)")
    if path_dxf and not path_dxf.lower().endswith(".dxf"):
        path_dxf += ".dxf"

    # the model
    created, failed, new_view = build_model(parts, sections, old, view_prefix, spacing, notes)

    # the files
    sh = Shared()
    files, file_error = None, None
    if path_dxf:
        try:
            files = write_files(path_dxf, parts, sections, sh, notes)
        except Exception as ex:
            file_error = u"{}".format(ex)

    if new_view is not None:
        uidoc.ActiveView = new_view
        for uiv in uidoc.GetOpenUIViews():
            if uiv.ViewId == new_view.Id:
                uiv.ZoomToFit()

    report(parts, skipped, sections, axis, ends, sh, length_m, spacing, created, failed, new_view,
           path_dxf if files else None, files, file_error, notes)


def bearing(sh, v):
    dv = sh.v(v)
    return math.degrees(math.atan2(dv[0], dv[1])) % 360.0


def report(parts, skipped, sections, axis, ends, sh, length_m, spacing, created, failed, view, path_dxf,
           files, file_error, notes):
    output.print_md(u"## Cross Sections - {}".format(spacing))
    output.print_md(u"Axis from the start to the end: bearing **{:.3f}°** at the start, **{:.3f}°** at the "
                    u"end (grid north = 0°, turns {:.2f}°). Length along the axis **{:.3f} m**, usual width "
                    u"{:.2f} m.".format(bearing(sh, axis.tangent(ends[0].s)), bearing(sh, axis.tangent(ends[1].s)),
                                        abs(axis.centre.turn_degrees()), length_m, axis.width * FT))
    output.print_md(u"Start: {}. End: {}.".format(end_text(ends[0]), end_text(ends[1])))
    first = sh.p(sections[0].origin)
    output.print_md(u"Section P01 plane passes through E {:.3f}, N {:.3f}.".format(first[0], first[1]))
    rows = []
    for sec in sections:
        cells = [section_name(sec.k, len(sections)), u"{:.3f}".format(sec.dist),
                 u"{:+.2f}".format(math.degrees(sec.skew))]
        for part in parts:
            cells.append(str(len(part.outlines.get(sec.k) or [])))
        rows.append(cells)
    output.print_table(rows, columns=[u"Section", u"Distance m", u"Angle°"] + [p.label for p in parts],
                       title=u"Outlines per element and section (angle: to square to the axis)")
    for part in parts:
        n = sum(1 for sec in sections if part.outlines.get(sec.k))
        output.print_md(u"- {} {}: cut in {} of {} sections".format(
            output.linkify(part.element.Id), part.label, n, len(sections)))
    if skipped:
        output.print_md(u"**Skipped (no solid geometry):** " + u", ".join(
            u"{} {}".format(output.linkify(p.element.Id), p.label) for p in skipped))
    output.print_md(u"Created **{}** model lines in view **{}**.".format(len(created), view.Name if view else "-"))
    if failed:
        output.print_md(u"{} edges were too short (under 0.8 mm) or could not be drawn in Revit.".format(failed))
    if notes.get("cut_failed"):
        output.print_md(u"**Warning:** {} cuts failed in Revit; those pieces are missing.".format(notes["cut_failed"]))
    if notes.get("merge_fallback"):
        output.print_md(u"{} times the pieces of an element could not be merged; their outlines are drawn "
                        u"separately.".format(notes["merge_fallback"]))
    if notes.get("warnings"):
        output.print_md(u"{} Revit warnings were dropped (typically 'Line is slightly off axis': those edges are "
                        u"slightly tilted in the model, and the lines follow them exactly).".format(notes["warnings"]))
    if notes.get("view_kept"):
        output.print_md(u"The old view '{}' is open, so it was kept. Delete it by hand.".format(notes["view_kept"]))
    if file_error:
        output.print_md(u"**The files could not be written:** {}".format(file_error))
    elif path_dxf:
        path_points, path_report, n_points, height = files
        output.print_md(u"**DXF:** {} (labels {:.2f} m high)  \n**Points:** {} ({} points: number, E, N, H, "
                        u"description; no header. In Civil 3D import with the format *PENZD (comma delimited)*.)  \n"
                        u"**Report:** {} (the same points with their section, distance and element)  \n"
                        u"Coordinates: shared (state grid) E/N and heights, in metres. Points are numbered 1, 2, "
                        u"3 ...; the description is the ID (P03-001).".format(path_dxf, height, path_points, n_points,
                                                                             path_report))
    else:
        output.print_md(u"No files were saved (the save dialog was cancelled).")


if __name__ == "__main__":
    main()
