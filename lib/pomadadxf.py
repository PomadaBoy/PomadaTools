# -*- coding: utf-8 -*-
"""A small DXF writer (AutoCAD 2000 / AC1015) for 3D lines, arcs, ellipses, splines and text.

No Revit and no third-party packages: works in IronPython 2.7 and CPython 3.
Coordinates are written as given (the caller converts units). Text and names outside ASCII
are written as \\U+XXXX, which AutoCAD reads in any language setting."""

import io
import math

ACI_RGB = {
    1: (255, 0, 0), 2: (255, 255, 0), 3: (0, 255, 0), 4: (0, 255, 255), 5: (0, 0, 255),
    6: (255, 0, 255), 7: (255, 255, 255), 8: (128, 128, 128), 9: (192, 192, 192),
}
# full-strength hues every 10 indices: 10 red, 20 .. 240 (15 degrees apart)
_HUES = [(255, 0, 0), (255, 63, 0), (255, 127, 0), (255, 191, 0), (255, 255, 0), (191, 255, 0),
         (127, 255, 0), (63, 255, 0), (0, 255, 0), (0, 255, 63), (0, 255, 127), (0, 255, 191),
         (0, 255, 255), (0, 191, 255), (0, 127, 255), (0, 63, 255), (0, 0, 255), (63, 0, 255),
         (127, 0, 255), (191, 0, 255), (255, 0, 255), (255, 0, 191), (255, 0, 127), (255, 0, 63)]
for _i, _rgb in enumerate(_HUES):
    ACI_RGB[10 * (_i + 1)] = _rgb

BAD_LAYER_CHARS = u'<>/\\":;?*|=`,'


def nearest_aci(rgb):
    """The AutoCAD colour index closest to an (r, g, b) colour (from the full hues and greys)."""
    r, g, b = rgb
    return min(ACI_RGB, key=lambda k: (ACI_RGB[k][0] - r) ** 2 + (ACI_RGB[k][1] - g) ** 2 + (ACI_RGB[k][2] - b) ** 2)


def dxf_text(s):
    """Escape a string for a DXF value: non-ASCII as \\U+XXXX, no line breaks."""
    out = []
    for ch in u"{}".format(s):
        o = ord(ch)
        if ch in u"\r\n":
            out.append(u" ")
        elif o < 128:
            out.append(ch)
        else:
            out.append(u"\\U+{:04X}".format(o))
    return u"".join(out)


def layer_name(s):
    name = u"".join(u"_" if c in BAD_LAYER_CHARS else c for c in u"{}".format(s)).strip()
    return name or u"0"


def _f(v):
    """A number as DXF text: full precision, no exponent for ordinary coordinates."""
    if v == 0:
        return "0.0"
    if 1e-6 <= abs(v) < 1e15:
        s = "{:.10f}".format(v).rstrip("0")
        return s + "0" if s.endswith(".") else s
    return repr(float(v))


def _cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _unit(a):
    n = math.sqrt(_dot(a, a))
    return (a[0] / n, a[1] / n, a[2] / n)


def ocs_axes(normal):
    """AutoCAD's arbitrary axis algorithm: the x and y axes of the object coordinate system."""
    n = _unit(normal)
    if abs(n[0]) < 1.0 / 64 and abs(n[1]) < 1.0 / 64:
        ax = _unit(_cross((0.0, 1.0, 0.0), n))
    else:
        ax = _unit(_cross((0.0, 0.0, 1.0), n))
    ay = _unit(_cross(n, ax))
    return ax, ay, n


class DxfWriter(object):
    def __init__(self):
        self._next = 0x30
        self.layers = []          # (name, aci)
        self._layer_names = set()
        self.entities = []        # lists of (code, value), without handle and owner
        self.bounds = None

    # ---------------- content ----------------

    def add_layer(self, name, aci=7):
        name = layer_name(name)
        if name.lower() not in self._layer_names and name != u"0":
            self._layer_names.add(name.lower())
            self.layers.append((name, int(aci)))
        return name

    def _grow(self, *points):
        for p in points:
            if self.bounds is None:
                self.bounds = [list(p), list(p)]
            else:
                for i in range(3):
                    self.bounds[0][i] = min(self.bounds[0][i], p[i])
                    self.bounds[1][i] = max(self.bounds[1][i], p[i])

    @staticmethod
    def _pt(code, p):
        return [(code, p[0]), (code + 10, p[1]), (code + 20, p[2])]

    def line(self, layer, a, b):
        self._grow(a, b)
        self.entities.append(("LINE", [(100, "AcDbEntity"), (8, layer), (100, "AcDbLine")]
                              + self._pt(10, a) + self._pt(11, b)))

    def arc(self, layer, center, radius, normal, start_point, end_point, mid_point=None):
        """Arc from start_point to end_point, counter-clockwise about normal. With mid_point the
        ends are swapped when needed so the arc passes through it."""
        ax, ay, n = ocs_axes(normal)

        def angle(p):
            v = [p[i] - center[i] for i in range(3)]
            return math.degrees(math.atan2(_dot(v, ay), _dot(v, ax))) % 360.0

        a0, a1 = angle(start_point), angle(end_point)
        if mid_point is not None and (angle(mid_point) - a0) % 360.0 > (a1 - a0) % 360.0:
            a0, a1 = a1, a0
        c = (_dot(center, ax), _dot(center, ay), _dot(center, n))
        self._grow(start_point, end_point, center)
        self.entities.append(("ARC", [(100, "AcDbEntity"), (8, layer), (100, "AcDbCircle")]
                              + self._pt(10, c) + [(40, radius)] + self._pt(210, n)
                              + [(100, "AcDbArc"), (50, a0), (51, a1)]))

    def circle(self, layer, center, radius, normal):
        ax, ay, n = ocs_axes(normal)
        c = (_dot(center, ax), _dot(center, ay), _dot(center, n))
        self._grow(center)
        self.entities.append(("CIRCLE", [(100, "AcDbEntity"), (8, layer), (100, "AcDbCircle")]
                              + self._pt(10, c) + [(40, radius)] + self._pt(210, n)))

    def ellipse(self, layer, center, major, normal, ratio, start_param, end_param):
        """major: vector from the centre to the end of the major axis; ratio = minor / major (<= 1).
        Runs counter-clockwise about normal from start_param to end_param (radians)."""
        self._grow(center)
        self.entities.append(("ELLIPSE", [(100, "AcDbEntity"), (8, layer), (100, "AcDbEllipse")]
                              + self._pt(10, center) + self._pt(11, major) + self._pt(210, _unit(normal))
                              + [(40, ratio), (41, start_param), (42, end_param)]))

    def spline(self, layer, degree, control_points, knots, weights=None, closed=False, periodic=False,
               normal=None):
        flags = (1 if closed else 0) | (2 if periodic else 0)
        rational = weights is not None and any(abs(w - 1.0) > 1e-12 for w in weights)
        if rational:
            flags |= 4
        tags = [(100, "AcDbEntity"), (8, layer), (100, "AcDbSpline")]
        if normal is not None:
            flags |= 8
            tags += self._pt(210, _unit(normal))
        tags += [(70, flags), (71, int(degree)), (72, len(knots)), (73, len(control_points)), (74, 0),
                 (42, 1e-10), (43, 1e-10)]
        tags += [(40, k) for k in knots]
        if rational:
            tags += [(41, w) for w in weights]
        for p in control_points:
            tags += self._pt(10, p)
        self._grow(*control_points)
        self.entities.append(("SPLINE", tags))

    def text(self, layer, point, height, text, angle_deg=0.0, align="left"):
        """Flat text (in the XY plane), vertically centred on point; align left or right of it."""
        h = {"left": 0, "center": 1, "right": 2}[align]
        self._grow(point)
        self.entities.append(("TEXT", [(100, "AcDbEntity"), (8, layer), (100, "AcDbText")]
                              + self._pt(10, point) + [(40, height), (1, dxf_text(text)), (50, angle_deg),
                                                       (72, h)]
                              + self._pt(11, point) + [(100, "AcDbText"), (73, 2)]))

    # ---------------- file ----------------

    def _handle(self):
        h = "{:X}".format(self._next)
        self._next += 1
        return h

    def save(self, path):
        out = []

        def tag(code, value):
            if isinstance(value, float):
                value = _f(value)
            out.append(u"{:>3}\r\n{}\r\n".format(code, value))

        def tags(pairs):
            for c, v in pairs:
                tag(c, v)

        H = self._handle
        h_vport_t, h_ltype_t, h_layer_t, h_style_t = H(), H(), H(), H()
        h_view_t, h_ucs_t, h_appid_t, h_dim_t, h_br_t = H(), H(), H(), H(), H()
        h_ms_br, h_ps_br = H(), H()
        h_root, h_groups, h_layouts, h_psdict, h_normal = H(), H(), H(), H(), H()
        h_lay_ms, h_lay_ps = H(), H()
        h_dim_std = H()

        lo, hi = self.bounds or [[0.0, 0.0, 0.0], [1.0, 1.0, 0.0]]
        cx, cy = (lo[0] + hi[0]) / 2.0, (lo[1] + hi[1]) / 2.0
        view_h = max(hi[1] - lo[1], (hi[0] - lo[0]) / 1.6, 1.0) * 1.1

        # header
        tags([(0, "SECTION"), (2, "HEADER"),
              (9, "$ACADVER"), (1, "AC1015"),
              (9, "$DWGCODEPAGE"), (3, "ANSI_1252"),
              (9, "$INSBASE")] + self._pt(10, (0.0, 0.0, 0.0)) +
             [(9, "$EXTMIN")] + self._pt(10, tuple(lo)) +
             [(9, "$EXTMAX")] + self._pt(10, tuple(hi)) +
             [(9, "$INSUNITS"), (70, 6),
              (9, "$MEASUREMENT"), (70, 1),
              (9, "$LUNITS"), (70, 2),
              (9, "$LUPREC"), (70, 3)])
        seed_at = len(out)
        tags([(9, "$HANDSEED"), (5, "0"), (0, "ENDSEC")])

        tags([(0, "SECTION"), (2, "CLASSES")])
        for name, cpp in (("ACDBDICTIONARYWDFLT", "AcDbDictionaryWithDefault"),
                          ("ACDBPLACEHOLDER", "AcDbPlaceHolder"),
                          ("LAYOUT", "AcDbLayout")):
            tags([(0, "CLASS"), (1, name), (2, cpp), (3, "ObjectDBX Classes"), (90, 0), (280, 0), (281, 0)])
        tag(0, "ENDSEC")

        # tables
        tags([(0, "SECTION"), (2, "TABLES")])

        def table(name, handle, count, extra=()):
            tags([(0, "TABLE"), (2, name), (5, handle), (330, "0"), (100, "AcDbSymbolTable"), (70, count)])
            tags(list(extra))

        def record(kind, owner, subclass, pairs, handle_code=5):
            tags([(0, kind), (handle_code, H()), (330, owner), (100, "AcDbSymbolTableRecord"), (100, subclass)])
            tags(pairs)

        table("VPORT", h_vport_t, 1)
        record("VPORT", h_vport_t, "AcDbViewportTableRecord",
               [(2, "*Active"), (70, 0), (10, 0.0), (20, 0.0), (11, 1.0), (21, 1.0), (12, cx), (22, cy),
                (13, 0.0), (23, 0.0), (14, 1.0), (24, 1.0), (15, 1.0), (25, 1.0), (16, 0.0), (26, 0.0),
                (36, 1.0), (17, 0.0), (27, 0.0), (37, 0.0), (40, view_h), (41, 1.6), (42, 50.0),
                (43, 0.0), (44, 0.0), (50, 0.0), (51, 0.0), (71, 0), (72, 1000), (73, 1), (74, 3),
                (75, 0), (76, 0), (77, 0), (78, 0), (281, 0), (65, 1), (110, 0.0), (120, 0.0), (130, 0.0),
                (111, 1.0), (121, 0.0), (131, 0.0), (112, 0.0), (122, 1.0), (132, 0.0), (79, 0), (146, 0.0)])
        tag(0, "ENDTAB")

        table("LTYPE", h_ltype_t, 3)
        for name, desc in (("ByBlock", ""), ("ByLayer", ""), ("Continuous", "Solid line")):
            record("LTYPE", h_ltype_t, "AcDbLinetypeTableRecord",
                   [(2, name), (70, 0), (3, desc), (72, 65), (73, 0), (40, 0.0)])
        tag(0, "ENDTAB")

        table("LAYER", h_layer_t, 1 + len(self.layers))
        for name, aci in [(u"0", 7)] + self.layers:
            record("LAYER", h_layer_t, "AcDbLayerTableRecord",
                   [(2, dxf_text(name)), (70, 0), (62, aci), (6, "Continuous"), (370, -3), (390, h_normal)])
        tag(0, "ENDTAB")

        table("STYLE", h_style_t, 1)
        record("STYLE", h_style_t, "AcDbTextStyleTableRecord",
               [(2, "Standard"), (70, 0), (40, 0.0), (41, 1.0), (50, 0.0), (71, 0), (42, 2.5),
                (3, "txt"), (4, "")])
        tag(0, "ENDTAB")

        table("VIEW", h_view_t, 0)
        tag(0, "ENDTAB")
        table("UCS", h_ucs_t, 0)
        tag(0, "ENDTAB")

        table("APPID", h_appid_t, 1)
        record("APPID", h_appid_t, "AcDbRegAppTableRecord", [(2, "ACAD"), (70, 0)])
        tag(0, "ENDTAB")

        table("DIMSTYLE", h_dim_t, 1, [(100, "AcDbDimStyleTable"), (71, 1), (340, h_dim_std)])
        tags([(0, "DIMSTYLE"), (105, h_dim_std), (330, h_dim_t), (100, "AcDbSymbolTableRecord"),
              (100, "AcDbDimStyleTableRecord"), (2, "Standard"), (70, 0)])
        tag(0, "ENDTAB")

        table("BLOCK_RECORD", h_br_t, 2)
        tags([(0, "BLOCK_RECORD"), (5, h_ms_br), (330, h_br_t), (100, "AcDbSymbolTableRecord"),
              (100, "AcDbBlockTableRecord"), (2, "*Model_Space"), (340, h_lay_ms)])
        tags([(0, "BLOCK_RECORD"), (5, h_ps_br), (330, h_br_t), (100, "AcDbSymbolTableRecord"),
              (100, "AcDbBlockTableRecord"), (2, "*Paper_Space"), (340, h_lay_ps)])
        tag(0, "ENDTAB")
        tag(0, "ENDSEC")

        # blocks
        tags([(0, "SECTION"), (2, "BLOCKS")])
        for name, br, paper in (("*Model_Space", h_ms_br, False), ("*Paper_Space", h_ps_br, True)):
            tags([(0, "BLOCK"), (5, H()), (330, br), (100, "AcDbEntity")] + ([(67, 1)] if paper else []) +
                 [(8, "0"), (100, "AcDbBlockBegin"), (2, name), (70, 0), (10, 0.0), (20, 0.0), (30, 0.0),
                  (3, name), (1, "")])
            tags([(0, "ENDBLK"), (5, H()), (330, br), (100, "AcDbEntity")] + ([(67, 1)] if paper else []) +
                 [(8, "0"), (100, "AcDbBlockEnd")])
        tag(0, "ENDSEC")

        # entities
        tags([(0, "SECTION"), (2, "ENTITIES")])
        for kind, pairs in self.entities:
            tags([(0, kind), (5, H()), (330, h_ms_br)])
            tags([(c, dxf_text(v) if c == 8 else v) for c, v in pairs])
        tag(0, "ENDSEC")

        # objects
        tags([(0, "SECTION"), (2, "OBJECTS"),
              (0, "DICTIONARY"), (5, h_root), (330, "0"), (100, "AcDbDictionary"), (281, 1),
              (3, "ACAD_GROUP"), (350, h_groups), (3, "ACAD_LAYOUT"), (350, h_layouts),
              (3, "ACAD_PLOTSTYLENAME"), (350, h_psdict),
              (0, "DICTIONARY"), (5, h_groups), (330, h_root), (100, "AcDbDictionary"), (281, 1),
              (0, "DICTIONARY"), (5, h_layouts), (330, h_root), (100, "AcDbDictionary"), (281, 1),
              (3, "Layout1"), (350, h_lay_ps), (3, "Model"), (350, h_lay_ms),
              (0, "ACDBDICTIONARYWDFLT"), (5, h_psdict), (330, h_root), (100, "AcDbDictionary"), (281, 1),
              (3, "Normal"), (350, h_normal), (100, "AcDbDictionaryWithDefault"), (340, h_normal),
              (0, "ACDBPLACEHOLDER"), (5, h_normal), (330, h_psdict)])
        for name, handle, br, flags, tab in (("Model", h_lay_ms, h_ms_br, 1712, 0),
                                             ("Layout1", h_lay_ps, h_ps_br, 688, 1)):
            tags([(0, "LAYOUT"), (5, handle), (330, h_layouts), (100, "AcDbPlotSettings"),
                  (1, ""), (2, "none_device"), (4, ""), (6, ""),
                  (40, 0.0), (41, 0.0), (42, 0.0), (43, 0.0), (44, 0.0), (45, 0.0), (46, 0.0), (47, 0.0),
                  (48, 0.0), (49, 0.0), (140, 0.0), (141, 0.0), (142, 1.0), (143, 1.0),
                  (70, flags), (72, 0), (73, 0), (74, 5), (7, ""), (75, 16), (147, 1.0), (148, 0.0), (149, 0.0),
                  (100, "AcDbLayout"), (1, name), (70, 1), (71, tab),
                  (10, 0.0), (20, 0.0), (11, 420.0), (21, 297.0),
                  (12, 0.0), (22, 0.0), (32, 0.0),
                  (14, 0.0), (24, 0.0), (34, 0.0), (15, 0.0), (25, 0.0), (35, 0.0),
                  (146, 0.0), (13, 0.0), (23, 0.0), (33, 0.0),
                  (16, 1.0), (26, 0.0), (36, 0.0), (17, 0.0), (27, 1.0), (37, 0.0),
                  (76, 0), (330, br)])
        tags([(0, "ENDSEC"), (0, "EOF")])

        out[seed_at + 1] = u"  5\r\n{:X}\r\n".format(self._next)
        with io.open(path, "w", encoding="ascii", newline="") as f:
            f.write(u"".join(out))
        return path
