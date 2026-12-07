# -*- coding: utf-8 -*-
"""Plain-Python helpers for Cross Sections (no Revit): bridge direction, stations, point order.

All 2D points are (x, y) tuples. Works in IronPython 2.7 and CPython 3."""

import math


def convex_hull(points):
    """Andrew's monotone chain. Returns the hull counter-clockwise, without repeating the first point."""
    pts = sorted(set(points))
    if len(pts) <= 2:
        return pts

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower = []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    upper = []
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


def long_direction(points):
    """Direction of the long side of the smallest rectangle around the points (plan).

    Returns (dx, dy, length, width): a unit vector along the long side, and the rectangle size.
    For a straight bridge that is the bridge direction; the sign is arbitrary."""
    hull = convex_hull(points)
    if len(hull) < 2:
        raise ValueError("not enough points")
    best = None
    n = len(hull)
    for i in range(n):
        a, b = hull[i], hull[(i + 1) % n]
        ex, ey = b[0] - a[0], b[1] - a[1]
        el = math.hypot(ex, ey)
        if el < 1e-12:
            continue
        ux, uy = ex / el, ey / el
        us = [p[0] * ux + p[1] * uy for p in hull]
        vs = [-p[0] * uy + p[1] * ux for p in hull]
        du, dv = max(us) - min(us), max(vs) - min(vs)
        area = du * dv
        if best is None or area < best[0] - 1e-9:
            best = (area, ux, uy, du, dv)
    _, ux, uy, du, dv = best
    if dv > du:                       # the long side is the other one
        ux, uy, du, dv = -uy, ux, dv, du
    return ux, uy, du, dv


def dominant_direction(rough, pieces):
    """The bridge direction from its pieces (segments, layers), so curved approach pieces at the ends
    do not tilt it.

    rough: (ux, uy) for everything together. pieces: [((ux, uy), weight), ...], each piece's own long
    side. Each piece is turned to whichever of its rectangle sides is nearest the rough direction
    (a deck segment can be wider than long), and the weighted median wins.
    Returns a unit (ux, uy) within 45 degrees of rough."""
    base = math.atan2(rough[1], rough[0])
    quarter = math.pi / 2
    deltas = []
    for (ux, uy), w in pieces:
        if w <= 0:
            continue
        dlt = (math.atan2(uy, ux) - base + quarter / 2) % quarter - quarter / 2
        deltas.append((dlt, w))
    if not deltas:
        return rough
    deltas.sort()
    half = sum(w for _, w in deltas) / 2.0
    acc = 0.0
    for dlt, w in deltas:
        acc += w
        if acc >= half:
            break
    a = base + dlt
    return math.cos(a), math.sin(a)


def stations(length, every=None, count=None, inset=0.001, min_gap=0.01):
    """Distances from the start where the sections are cut, in the same unit as length.

    every: a section every this distance, from the start, and always one at the end.
    count: this many sections with equal gaps, the first at the start, the last at the end.
    The two end sections are moved `inset` inside, so the cut always meets the element.
    A regular section closer than `min_gap` to the end section is left out."""
    if length <= 2 * inset:
        raise ValueError("the elements are too short")
    first, last = inset, length - inset
    if count is not None:
        count = int(count)
        if count < 2:
            raise ValueError("at least 2 sections")
        step = (last - first) / (count - 1)
        return [first + i * step for i in range(count)]
    if every is None or every <= 0:
        raise ValueError("the distance must be more than 0")
    out = [first]
    k = 1
    while True:
        s = k * every
        if s >= last - min_gap:
            break
        out.append(s)
        k += 1
    out.append(last)
    return out


def section_name(index, total):
    """P01, P02, ... (P001 when there are 100 or more)."""
    width = 3 if total >= 100 else 2
    return "P{0:0{1}d}".format(index + 1, width)


def section_label(index, total, distance):
    return u"{}  {:.2f} m".format(section_name(index, total), distance)


def signed_area(points):
    a = 0.0
    n = len(points)
    for i in range(n):
        x1, y1 = points[i]
        x2, y2 = points[(i + 1) % n]
        a += x1 * y2 - x2 * y1
    return a / 2.0


def drop_close(points, tol):
    """Remove points closer than tol to the previous one (and a closing duplicate of the first)."""
    out = []
    for p in points:
        if not out or math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) >= tol:
            out.append(p)
    while len(out) > 1 and math.hypot(out[0][0] - out[-1][0], out[0][1] - out[-1][1]) < tol:
        out.pop()
    return out


def clockwise_from_top_left(points):
    """Indices of a closed outline's points: clockwise (x right, y up), starting at the corner
    nearest the top-left of its bounding box."""
    n = len(points)
    if n == 0:
        return []
    order = list(range(n))
    if n >= 3 and signed_area(points) > 0:      # counter-clockwise: turn it round
        order.reverse()
    xmin = min(p[0] for p in points)
    ymax = max(p[1] for p in points)
    start = min(range(n), key=lambda k: (points[order[k]][0] - xmin) + (ymax - points[order[k]][1]))
    return order[start:] + order[:start]


def readable_angle(angle_deg):
    """Text along a direction, turned round when it would read upside down.

    Returns (angle in [0, 360), flipped) - flipped means the text now runs the other way."""
    a = angle_deg % 360.0
    if 90.0 < a <= 270.0:
        return (a + 180.0) % 360.0, True
    return a, False
