// What stands against an Area's flat face, and the face cut by it (CONTEXT.md: Area): a wall's
// part in one room, a slab's soffit between the beams. What of the face another Element covers is
// no part of it; what is left falls into parts, each a face of its own as faces.js wholeFace has
// one, so it is measured, drawn and cut by lines (facecut.js) like any.
//
// A cover says what it covers: { lines: [[[x, y], [x, y]], ...] on the face's plane, among them
// all its edges, has(q): whether it covers q }.
// Pure: testable in Node.
import { inFace, nearestOn, ringArea, to3, triangles } from './sketch.js';
import { CRACK } from './split.js';
import { Regions, inRing, sides } from './regions.js';
import { inPiece, middle } from './facecut.js';

/** What is in front of a face starts here (metres): what lies nearer to its plane is in it. */
export const FRONT = 0.001;
/** A side of a body stands near a face when it looks at it, within 45°: the slanted side of a beam at an angle only leads away from it. */
const LOOKS = Math.SQRT1_2;
/** What is left of a face, or a spot covered in it, smaller than this (m²) is none. */
const TINY = 1e-4;
/** A slit left between two covers, or a cover and an edge (a partition not quite up to its slab), is closed up to near, and to this at most (metres). */
const SLIT = 0.02;
/** The edge on both sides of a spot is on one line within this (metres). */
const IN_LINE = 0.005;

// ---------- categories ----------
// Revit's, IFC's and, in a drawing, layers' (A-DOOR, P-PIPE): what stands in an opening or is fixed on a face, and what has no body of its own
const NOT = [
  /^(curtain (panels|wall mullions|systems)|doors|windows|furniture( systems)?|casework|railings|handrails|top rails|supports|terminations|balusters|planting|entourage|signage|parking|topography|toposolid|site|mass|rooms|spaces|areas)$/i,
  /(equipment|fixtures?|devices|sprinklers|air terminals|ducts?\b|duct |pipes?\b|pipe |conduits?|cable trays?|wires|rebar|reinforcement|connections|stiffeners|fasteners|insulations?|linings?)/i,
  /^ifc(door|window|curtainwall|furni|systemfurni|railing|flow|distribution|pipe|duct|cable|energy|sanitary|lightfixture|lamp|airterminal|valve|pump|fan|outlet|switchingdevice|sensor|actuator|alarm|controller|reinforcing|tendon|fastener|mechanicalfastener|discreteaccessory|space|opening|virtual|grid|annotation|site|geographic|transport|zone|spatialzone)/i,
  /(^|[-_$|])(doors?|glaz|wind|furn|case|eqpm|hral|rail|fixt|pfix|sanr|pipe|ducts?|hvac|lite|powr|cabl|rbar|plnt|topo)([-_$|]|$)/i,
];
/** Whether Elements of a category cut the faces they stand against: walls, slabs, beams do; doors, furniture, pipes do not. */
export const coversFaces = (category) => !NOT.some((x) => x.test(String(category ?? '').trim()));

// ---------- an Element's cover ----------
/**
 * What an Element in front of a face covers of it. tris: its triangles on the face's plane, nine
 * numbers each: x, y and how far in front of the face (metres), three times, those behind and far
 * in front too. near: how far from the face it may stand. Covered is where its body goes through
 * the face's plane, or a side of it looks at the face from within near. null when it covers nothing.
 */
export function coverOf(tris, near) {
  const far = Math.max(near, FRONT), lines = [], open = new Map(), list = [];
  const key = (q) => `${Math.round(q[0] * 1e5)},${Math.round(q[1] * 1e5)}`;
  for (let i = 0; i < tris.length; i += 9) {
    const [ax, ay, at, bx, by, bt, cx, cy, ct] = tris.subarray(i, i + 9);
    const T = [[ax, ay, at], [bx, by, bt], [cx, cy, ct]], size = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    // where it goes through the plane just in front of the face
    const cut = [];
    for (let k = 0; k < 3; k++) {
      const p = T[k], q = T[(k + 1) % 3];
      if ((p[2] > FRONT) !== (q[2] > FRONT)) { const f = (FRONT - p[2]) / (q[2] - p[2]); cut.push([p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])]); }
    }
    if (cut.length === 2) lines.push(cut);
    if (Math.abs(size) <= 1e-12) continue;   // square to the face
    const faces = size < 0;                  // the body begins there, going away from the face
    const looks = faces && -size > LOOKS * Math.hypot(size, (by - ay) * (ct - at) - (bt - at) * (cy - ay), (bt - at) * (cx - ax) - (bx - ax) * (ct - at));
    list.push({ T, size, faces, looks, x0: Math.min(ax, bx, cx), x1: Math.max(ax, bx, cx), y0: Math.min(ay, by, cy), y1: Math.max(ay, by, cy) });
    if (!looks || Math.max(at, bt, ct) < -FRONT || Math.min(at, bt, ct) > far) continue;
    // its part between the face and near, as laid on the face; sides two of them share go
    let ring = T;
    for (const [lim, s] of [[-FRONT, 1], [far, -1]]) {
      const next = [];
      ring.forEach((p, k) => {
        const q = ring[(k + 1) % ring.length], dp = s * (p[2] - lim), dq = s * (q[2] - lim);
        if (dp >= 0) next.push(p);
        if ((dp > 0 && dq < 0) || (dp < 0 && dq > 0)) next.push(p.map((x, m) => x + (dp / (dp - dq)) * (q[m] - x)));
      });
      ring = next;
    }
    if (ring.length >= 3) for (const [p, q] of sides(ring)) {
      const a = key(p), b = key(q);
      if (a === b) continue;
      if (open.has(`${b}|${a}`)) open.delete(`${b}|${a}`); else open.set(`${a}|${b}`, [[p[0], p[1]], [q[0], q[1]]]);
    }
  }
  lines.push(...open.values());
  if (!lines.length) return null;
  return {
    lines,
    has(q) {
      let above = Infinity, below = -Infinity, over = 0, under = 0, leaves = false, enters = false;
      for (const { T: [a, b, c], size, faces, looks, x0, x1, y0, y1 } of list) {
        if (q[0] < x0 || q[0] > x1 || q[1] < y0 || q[1] > y1) continue;
        const u = ((b[0] - q[0]) * (c[1] - q[1]) - (b[1] - q[1]) * (c[0] - q[0])) / size, v = ((c[0] - q[0]) * (a[1] - q[1]) - (c[1] - q[1]) * (a[0] - q[0])) / size;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const t = u * a[2] + v * b[2] + (1 - u - v) * c[2];
        if (looks && t >= -FRONT && t <= far) return true;
        if (t > FRONT) { over++; if (t < above) { above = t; leaves = !faces; } } else { under++; if (t > below) { below = t; enters = faces; } }
      }
      // inside its body there: between where it is entered and left, or by the count (a body in a body); an open sheet has no inside
      return (leaves && enters) || (over % 2 === 1 && under % 2 === 1);
    },
  };
}

// ---------- the face cut ----------
/** Points of covers within CRACK of the face's corners and edges put on them. */
function snapped(lines, outline) {
  const corners = outline.map(([a]) => a);
  const boxes = outline.map(([a, b]) => [Math.min(a[0], b[0]) - CRACK, Math.min(a[1], b[1]) - CRACK, Math.max(a[0], b[0]) + CRACK, Math.max(a[1], b[1]) + CRACK]);
  const put = (q) => {
    let best = null, d = CRACK;
    for (const c of corners) if (Math.abs(c[0] - q[0]) <= d && Math.abs(c[1] - q[1]) <= d) { const l = Math.hypot(c[0] - q[0], c[1] - q[1]); if (l <= d) { d = l; best = c; } }
    if (best) return best;
    outline.forEach(([a, b], i) => {
      const x = boxes[i];
      if (q[0] < x[0] || q[0] > x[2] || q[1] < x[1] || q[1] > x[3]) return;
      const n = nearestOn(q, a, b);
      if (n.d <= d) { d = n.d; best = n.at; }
    });
    return best ?? q;
  };
  return lines.map(([a, b]) => [put(a), put(b)]);
}

/** Lines across the slits, up to tol wide, from the corners of each group of lines ([[a, b], ...]) to the nearest line of another. */
function across(groups, tol) {
  const out = [], box = (l) => [Math.min(l[0][0], l[1][0]), Math.min(l[0][1], l[1][1]), Math.max(l[0][0], l[1][0]), Math.max(l[0][1], l[1][1])];
  const all = groups.map((lines) => {
    const boxes = lines.map(box);
    return { lines, boxes, box: boxes.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]) };
  });
  const near = (q, b) => q[0] >= b[0] - tol && q[0] <= b[2] + tol && q[1] >= b[1] - tol && q[1] <= b[3] + tol;
  all.forEach((g, i) => {
    const corners = new Map(g.lines.flat().map((q) => [`${q[0].toFixed(5)},${q[1].toFixed(5)}`, q]));
    all.forEach((h, j) => {
      if (i === j) return;
      for (const q of corners.values()) {
        if (!near(q, h.box)) continue;
        let best = null, d = tol;
        for (let k = 0; k < h.lines.length; k++) {
          if (!near(q, h.boxes[k])) continue;
          const n = nearestOn(q, ...h.lines[k]);
          if (n.d <= d) { d = n.d; best = n.at; }
        }
        if (best && d > 1e-5) out.push([q, best]);
      }
    });
  });
  return out;
}

/**
 * Bites into a ring (anticlockwise): where its edge goes into it and comes back to go on in the
 * same line, as a beam's end under a ceiling leaves in a wall. Each as a ring, anticlockwise.
 */
function bitesOf(ring) {
  const n = ring.length, at = (i) => ring[i % n], out = [];
  for (let i = 0; i < n; i++) {
    const a = at(i), from = at(i + 1), l = Math.hypot(from[0] - a[0], from[1] - a[1]);
    if (!(l > CRACK)) continue;
    const d = [(from[0] - a[0]) / l, (from[1] - a[1]) / l];
    const along = (q) => (q[0] - from[0]) * d[0] + (q[1] - from[1]) * d[1], into = (q) => (q[1] - from[1]) * d[0] - (q[0] - from[0]) * d[1];
    const pts = [from];
    for (let j = i + 2; j < i + n; j++) {
      const q = at(j), next = at(j + 1);
      if (into(q) < -IN_LINE) break;   // out of it, past the line
      pts.push(q);
      if (into(q) > IN_LINE || along(q) <= 0) continue;
      const go = along(next) - along(q);
      if (go > CRACK && Math.abs(into(next) - into(q)) <= 0.02 * go) { out.push([...pts].reverse()); break; }
    }
  }
  return out.filter((r) => ringArea(r) > TINY);
}

/**
 * A flat face (faces.js wholeFace) cut by covers, near: how near they were asked for. Returns { parts, coverAt(q): which cover hides q
 * (its place in covers), -1 for none }; each part, the biggest first, a face like the whole one,
 * with a flat, area, openings, opens, gaps and border of its own, and
 *   piece  { outline, holes } on the plane
 *   at     a point in it, [x, y]
 *   whole  the face it is of
 * Openings are the face's, and the spots covered inside a part or in its edge, the part going on
 * at both sides of it (a beam's end); a strip along a whole edge, or one that divides the face, is
 * none. When nothing is covered, the one part is the face itself.
 */
export function cutByCovers(face, covers, near = 0) {
  const { flat, gaps } = face, plane = flat.plane;
  const coverAt = (q) => covers.findIndex((c) => c.has(q));
  const outline = [...flat.edges.map((e) => [[e[0], e[1]], [e[2], e[3]]]), ...gaps.flatMap(sides)];
  // slits are closed on a face much wider than they are: a steel plate's edge is no slit
  const around = flat.edges.reduce((t, e) => t + Math.hypot(e[0] - e[2], e[1] - e[3]), 0), wide = Math.min(Math.max(near, CRACK), SLIT);
  const slit = [wide, CRACK].find((w) => (2 * flat.area) / around > 5 * w) ?? 0;
  const lines = covers.map((c) => snapped(c.lines, outline));
  const all = new Regions([...outline, ...lines.flat(), ...(slit ? across([outline, ...lines], slit) : [])]), { list } = all;
  let cut = false;
  for (const r of list) {
    r.gap = gaps.findIndex((g) => inRing(r.mid, g));
    r.on = r.gap < 0 && inFace(flat, r.mid);
    r.by = r.on || r.gap >= 0 ? coverAt(r.mid) : -1;
    if (r.on && r.by >= 0) cut = true;
    if (r.on && r.by < 0 && r.width < slit && covers.length) r.by = 0;   // a slit
    r.left = r.on && r.by < 0;
  }
  if (!cut) return { parts: [face], coverAt };
  const parts = all.join((r) => r.left).filter((x) => x.area > TINY).sort((a, b) => b.area - a.area);
  const opens = parts.map(() => []);
  const give = (i, rings, area, of) => opens[i].push({ area, of, rings });
  // the openings of the face, as far as nothing covers them: to the part each borders most
  const sets = parts.map((x) => new Set(x.regions));
  gaps.forEach((g, k) => {
    for (const x of all.join((r) => r.gap === k && r.by < 0)) {
      const own = new Set(x.regions);
      let best = -1, most = 0;
      sets.forEach((s, i) => { const l = all.shared(own, s); if (l > most) { most = l; best = i; } });
      if (best >= 0) give(best, [x.outline], x.area, Math.abs(ringArea(g)));
    }
  });
  // the spots covered in a part, and in its edges
  parts.forEach((part, i) => {
    const inside = (ring) => list.filter((r) => inRing(r.mid, ring));
    const spots = new Set();
    for (const h of part.holes) for (const r of inside(h)) if (r.by >= 0) spots.add(r);
    for (const b of bitesOf(part.outline)) {
      const in_ = inside(b);
      // all of it known: nothing past the face's own edge
      if (Math.abs(in_.reduce((t, r) => t + (r.on || r.gap >= 0 ? r.area : 0), 0) - ringArea(b)) > Math.max(TINY, 1e-3 * ringArea(b))) continue;
      for (const r of in_) if (r.by >= 0) spots.add(r);
    }
    gaps.forEach((g, k) => { for (const x of all.join((r) => spots.has(r) && r.gap === k)) give(i, [x.outline], x.area, Math.abs(ringArea(g))); });
    for (const x of all.join((r) => spots.has(r) && r.gap < 0)) if (x.area > TINY) give(i, [x.outline], x.area, x.area);
  });
  return {
    coverAt,
    parts: parts.map((x, i) => {
      const { outline: ring, holes, area } = x, { all: at, tris } = triangles(ring, holes), edges = [ring, ...holes].flatMap(sides);
      const own = { plane, area, edges: edges.map(([a, b]) => [...a, ...b]), tris: tris.map((t) => t.flatMap((k) => at[k])) };
      return {
        ...face, flat: own, area, whole: face, piece: { outline: ring, holes },
        at: middle({ flat: own }, { outline: ring, holes, own: [] }),
        opens: opens[i].map(({ area: a, of }) => ({ area: a, of })), openings: opens[i].reduce((t, o) => t + o.area, 0),
        gaps: opens[i].flatMap((o) => o.rings.map((r) => Object.assign([...r], { of: o.of }))),
        border: edges.map(([a, b]) => [to3(plane, a), to3(plane, b)]),
      };
    }),
  };
}

/** What a face marked already covers of another in its plane: at(q): a point on this plane, on that one's; back(q) the other way. */
export function coverOfFace(face, at, back) {
  const { flat, piece } = face, rings = piece ? [piece.outline, ...piece.holes].flatMap(sides) : flat.edges.map((e) => [[e[0], e[1]], [e[2], e[3]]]);
  return { lines: rings.map(([a, b]) => [back(a), back(b)]), has: (q) => (piece ? inPiece(piece, at(q)) : inFace(flat, at(q))) };
}
