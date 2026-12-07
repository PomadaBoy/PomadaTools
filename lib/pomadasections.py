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


def _local_fit(xs, ys, x0, half):
    """Least squares y = b0 + b1 u + b2 u^2 (u = x - x0) over |u| <= half.
    Returns (value, slope, curvature) at x0 - (b0, b1, 2 b2) - or None.
    Falls back to a straight line when there are too few points for a curve."""
    s = [0.0] * 5
    t = [0.0] * 3
    n = 0
    for x, y in zip(xs, ys):
        u = x - x0
        if abs(u) > half:
            continue
        n += 1
        p = 1.0
        for k in range(5):
            s[k] += p
            if k < 3:
                t[k] += p * y
            p *= u
    if n >= 5:
        m = [[s[0], s[1], s[2], t[0]], [s[1], s[2], s[3], t[1]], [s[2], s[3], s[4], t[2]]]
        size = 3
    elif n >= 2:
        m = [[s[0], s[1], t[0]], [s[1], s[2], t[1]]]
        size = 2
    else:
        return None
    for c in range(size):                      # Gauss-Jordan with partial pivoting
        piv = max(range(c, size), key=lambda r: abs(m[r][c]))
        if abs(m[piv][c]) < 1e-12:
            return None
        m[c], m[piv] = m[piv], m[c]
        for r in range(size):
            if r != c:
                f = m[r][c] / m[c][c]
                m[r] = [m[r][k] - f * m[c][k] for k in range(size + 1)]
    b2 = m[2][size] / m[2][2] if size == 3 else 0.0
    return m[0][size] / m[0][0], m[1][size] / m[1][1], 2.0 * b2


class CentreLine(object):
    """The bridge axis as a = f(s) in a frame along a rough direction: s along it, a across it.
    Between the grid points values are interpolated. Beyond the ends it keeps bending as it did at
    the end (curvature) for `reach`, then goes on straight - so it follows a curve into the strips left
    out at a skewed end."""

    def __init__(self, s, a, slope, curvature=None, reach=0.0):
        self.s, self.av, self.sl = list(s), list(a), list(slope)
        self.cv = list(curvature) if curvature else [0.0] * len(self.s)
        self.reach = reach
        self.cum = [0.0]
        for i in range(1, len(self.s)):
            ds = self.s[i] - self.s[i - 1]
            k0 = math.sqrt(1 + self.sl[i - 1] ** 2)
            k1 = math.sqrt(1 + self.sl[i] ** 2)
            self.cum.append(self.cum[-1] + ds * (k0 + k1) / 2.0)

    def _seg(self, x):
        s = self.s
        if x <= s[0]:
            return -1
        if x >= s[-1]:
            return len(s) - 1
        lo, hi = 0, len(s) - 1
        while hi - lo > 1:
            mid = (lo + hi) // 2
            if s[mid] <= x:
                lo = mid
            else:
                hi = mid
        return lo

    def _beyond(self, x, end):
        """(value, slope) past the first (end=0) or last (end=-1) grid point."""
        u = x - self.s[end]
        uq = max(-self.reach, min(self.reach, u))
        s0, c0 = self.sl[end], self.cv[end]
        return self.av[end] + s0 * uq + 0.5 * c0 * uq * uq + (s0 + c0 * uq) * (u - uq), s0 + c0 * uq

    def _beyond_length(self, x, end):
        """Length along the axis from the end grid point to x (negative before it); Simpson's rule."""
        x0 = self.s[end]
        n = 32
        h = (x - x0) / n
        tot = 0.0
        for k in range(n + 1):
            w = 1 if k in (0, n) else (4 if k % 2 else 2)
            tot += w * math.sqrt(1 + self._beyond(x0 + k * h, end)[1] ** 2)
        return tot * h / 3.0

    def a(self, x):
        i = self._seg(x)
        if i < 0:
            return self._beyond(x, 0)[0]
        if i >= len(self.s) - 1:
            return self._beyond(x, -1)[0]
        w = (x - self.s[i]) / (self.s[i + 1] - self.s[i])
        return self.av[i] + w * (self.av[i + 1] - self.av[i])

    def slope(self, x):
        i = self._seg(x)
        if i < 0:
            return self._beyond(x, 0)[1]
        if i >= len(self.s) - 1:
            return self._beyond(x, -1)[1]
        w = (x - self.s[i]) / (self.s[i + 1] - self.s[i])
        return self.sl[i] + w * (self.sl[i + 1] - self.sl[i])

    def length(self, x):
        """Length along the axis from the first grid point (negative before it)."""
        i = self._seg(x)
        if i < 0:
            return self._beyond_length(x, 0)
        if i >= len(self.s) - 1:
            return self.cum[-1] + self._beyond_length(x, -1)
        k0 = math.sqrt(1 + self.sl[i] ** 2)
        k1 = math.sqrt(1 + self.slope(x) ** 2)
        return self.cum[i] + (x - self.s[i]) * (k0 + k1) / 2.0

    def s_at(self, length, lo, hi):
        """The s where the length along the axis is `length` (searched between lo and hi)."""
        f = lambda x: self.length(x) - length
        r = crossing(f, lo, hi)
        return r if r is not None else (lo if f(lo) > 0 else hi)

    def turn_degrees(self):
        return math.degrees(math.atan(self.sl[-1]) - math.atan(self.sl[0]))


def centre_line(samples, lo, hi, step, half, min_fraction=0.99):
    """The middle between the left and right edges, along the bridge.

    samples: (s, a) plan points of the elements (s along a rough direction, a across it).
    Every `step` the left and right extremes give a centre point; strips narrower than min_fraction
    of the width around them (+-half) are left out - at the ends a skewed end face cuts across them,
    and their middle is not the axis. A bridge that gets wider or narrower keeps its strips.
    The centre points are smoothed with a local quadratic fit over +-half, which follows a curve
    without bias. Returns (CentreLine, usual width)."""
    nb = max(1, int(math.ceil((hi - lo) / step)))
    amin = [float("inf")] * nb
    amax = [float("-inf")] * nb
    for s, a in samples:
        k = min(nb - 1, max(0, int((s - lo) / step)))
        if a < amin[k]:
            amin[k] = a
        if a > amax[k]:
            amax[k] = a
    strips = [(lo + (k + 0.5) * step, (amin[k] + amax[k]) / 2.0, amax[k] - amin[k], k)
              for k in range(nb) if amin[k] <= amax[k]]
    if not strips:
        raise ValueError("no points")
    widths = sorted(st[2] for st in strips)
    width = widths[len(widths) // 2]

    def local_width(x):
        near = sorted(w for s, _, w, _ in strips if abs(s - x) <= half)
        return near[len(near) // 2]

    full = set(k for s, _, w, k in strips if w >= min_fraction * local_width(s))
    # a strip next to a cut one may itself be cut a little, which moves its middle: leave it out too
    good = [(s, c) for s, c, _, k in strips if k in full and k - 1 in full and k + 1 in full]
    if len(good) < 2:
        mid = sum(c for _, c in good or [(0, strips[0][1])]) / max(1, len(good))
        return CentreLine([lo, hi], [mid, mid], [0.0, 0.0]), width
    xs = [g[0] for g in good]
    ys = [g[1] for g in good]
    grid, vals, slopes, curvs = [], [], [], []
    for x in xs:
        fit = _local_fit(xs, ys, x, half)
        if fit is None:
            continue
        grid.append(x)
        vals.append(fit[0])
        slopes.append(fit[1])
        curvs.append(fit[2])
    if len(grid) < 2:
        return CentreLine([lo, hi], [ys[0], ys[0]], [0.0, 0.0]), width
    return CentreLine(grid, vals, slopes, curvs, reach=2 * half), width


def crossing(f, lo, hi, steps=200, tol=1e-10):
    """A root of f between lo and hi: the first sign change found by stepping, then bisection.
    None when f keeps its sign."""
    prev_x, prev = lo, f(lo)
    if prev == 0:
        return lo
    for i in range(1, steps + 1):
        x = lo + (hi - lo) * i / float(steps)
        v = f(x)
        if v == 0:
            return x
        if (v > 0) != (prev > 0):
            a, b, fa = prev_x, x, prev
            for _ in range(200):
                m = (a + b) / 2.0
                fm = f(m)
                if (fm > 0) == (fa > 0):
                    a, fa = m, fm
                else:
                    b = m
                if b - a < tol:
                    break
            return (a + b) / 2.0
        prev_x, prev = x, v
    return None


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


def point_digits(most):
    """Digits for the point counter in a section: 3, more when a section has 1000 points or more."""
    return max(3, len(str(int(most))))


def point_id(index, total, n, digits=3):
    """P03-001: section P03, its point 1."""
    return u"{0}-{1:0{2}d}".format(section_name(index, total), n, digits)


def point_number(index, n, digits=3):
    """The point number for survey software, read like the ID: P03-001 -> 3001, P337-012 -> 337012."""
    return (index + 1) * 10 ** digits + n


def label_height(distances, largest=0.5, share=0.5, step=0.05, smallest=0.05):
    """Text height for the section labels: `share` of the usual gap between sections (the median, so a
    short last gap does not shrink them all), to the nearest `step`, between `smallest` and `largest`."""
    gaps = sorted(b - a for a, b in zip(distances, distances[1:]))
    if not gaps:
        return largest
    m = len(gaps)
    median = gaps[m // 2] if m % 2 else (gaps[m // 2 - 1] + gaps[m // 2]) / 2.0
    h = math.floor(share * median / step + 0.5) * step     # not round(): IronPython and CPython differ on halves
    return max(smallest, min(largest, h))


def _point_segment(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    ll = dx * dx + dy * dy
    t = 0.0 if ll == 0 else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / ll))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


def segment_distance(a0, a1, b0, b1):
    """Shortest distance between two segments in the plane (0 when they cross)."""
    def side(p, q, r):
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    d1, d2 = side(b0, b1, a0), side(b0, b1, a1)
    d3, d4 = side(a0, a1, b0), side(a0, a1, b1)
    if ((d1 > 0) != (d2 > 0)) and ((d3 > 0) != (d4 > 0)) and d1 and d2 and d3 and d4:
        return 0.0
    return min(_point_segment(a0, b0, b1), _point_segment(a1, b0, b1),
               _point_segment(b0, a0, a1), _point_segment(b1, a0, a1))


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
