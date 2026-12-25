// Measuring: point to point, 3-axis laser and position markers. Points are anchored to the
// element they were taken on (local = point without its explode offset), so they move
// with Explode and the numbers stay the real, unexploded ones.
import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import * as U from './units.js';
import { drawnPoint } from './frames.js';

const DISTANCE_COLOUR = '#eb6834';

/** A coordinate: always metres (units.js), said so when lengths are shown in another unit. */
const coord = (v) => `${U.metres(v)}${U.unitOf('length') === 'm' ? '' : ' m'}`;

/** Where an anchor is drawn now (with the explode offset). */
export const drawnAt = (a) => drawnPoint(a.e, a.local);
/** Where an anchor really is (no explode). */
const realAt = (a) => a.local.clone();

export class Measure {
  /**
   * overlay: scene drawn on top; host: HTML layer for dots and labels;
   * frames: where things are (frames.js): positions in the scene File's own or Survey coordinates
   */
  constructor(overlay, host, frames) {
    this.overlay = overlay;
    this.host = host;
    this.frames = frames;
    this.items = [];
    this.nextId = 1;
    this.materials = new Map();
    this.size = [1, 1];
    this.snap = host.appendChild(Object.assign(document.createElement('div'), { className: 'msnap', hidden: true }));
    this.rubber = null;      // the line from the first point to the pointer
  }

  /** An anchor in the scene File's own coordinates (Revit's, an IFC's), as built. */
  own(a) { return this.frames.own(realAt(a)); }
  /** Survey coordinates of own ones, when the scene has them; else null. */
  survey(r) { return this.frames.surveyOf(r); }

  material(colour) {
    let m = this.materials.get(colour);
    if (!m) {
      m = new LineMaterial({ color: colour, linewidth: 3, depthTest: false, transparent: true });
      m.resolution.set(...this.size);
      this.materials.set(colour, m);
    }
    return m;
  }

  setSize(w, h) {
    this.size = [w, h];
    for (const m of this.materials.values()) m.resolution.set(w, h);
  }

  line(colour, from, to) {
    const g = new LineGeometry();
    g.setPositions([0, 0, 0, 1, 1, 1]);
    const l = new Line2(g, this.material(colour));
    l.renderOrder = 11;
    l.userData.ends = [from, to];
    this.overlay.add(l);
    this.placeLine(l);
    return l;
  }

  placeLine(l) {
    const [a, b] = l.userData.ends.map((x) => (typeof x === 'function' ? x() : drawnAt(x)));
    l.geometry.setPositions([a.x, a.y, a.z, b.x, b.y, b.z]);
    l.computeLineDistances();
  }

  el(className, text, colour) {
    const d = document.createElement('div');
    d.className = className;
    if (text != null) d.textContent = text;
    if (colour) d.style.setProperty('--mc', colour);
    this.host.appendChild(d);
    return d;
  }

  dot(anchor, colour) { return { el: this.el('mdot', null, colour), at: () => drawnAt(anchor) }; }

  add(item) {
    item.id = this.nextId++;
    this.items.push(item);
    return item;
  }

  addDistance(a, b) {
    const pa = realAt(a), pb = realAt(b);
    const d = pa.distanceTo(pb);
    const ra = this.own(a), rb = this.own(b);
    const item = {
      kind: 'distance', anchors: [a, b], d, delta: [rb[0] - ra[0], rb[1] - ra[1], rb[2] - ra[2]],
      lines: [this.line(DISTANCE_COLOUR, a, b)],
      marks: [this.dot(a, DISTANCE_COLOUR), this.dot(b, DISTANCE_COLOUR),
        { el: this.el('mlabel', U.len(d), DISTANCE_COLOUR), at: () => drawnAt(a).lerp(drawnAt(b), 0.5), text: () => U.len(d) }],
    };
    return this.add(item);
  }

  /** Position: survey coordinates (East, North, elevation) when the scene has them, else the scene File's own. */
  addPoint(a) {
    const r = this.own(a), survey = this.survey(r);
    const text = () => (survey
      ? `E ${coord(survey[0])}\nN ${coord(survey[1])}\nZ ${coord(survey[2])}`
      : `X ${coord(r[0])}\nY ${coord(r[1])}\nZ ${coord(r[2])}`);
    const item = {
      kind: 'point', anchors: [a], at: r, survey, lines: [],
      marks: [this.dot(a, '#1b222c'), { el: this.el('mlabel mpos', text()), at: () => drawnAt(a), above: true, text }],
    };
    return this.add(item);
  }

  /**
   * beams: [{ label, colour, from, to, d, bent? }]: one line each, end to end, with its total d; bent:
   * along a face that is a little rounded, so by way of the origin, which lies on it.
   * info: { along: [{ name, plus, minus, span }, ...], thickness, clear }, for the list and tests.
   */
  addLaser(origin, beams, info) {
    const lines = [], marks = [this.dot(origin, '#1b222c')];
    const ends = [];
    for (const b of beams) {
      for (const [p, q] of b.bent ? [[b.from, origin], [origin, b.to]] : [[b.from, b.to]]) lines.push(this.line(b.colour, p, q));
      for (const end of [b.from, b.to]) {
        if (end === origin) continue;
        marks.push(this.dot(end, b.colour));
        ends.push(end);
      }
      // where the label goes: b.at = [from, to, t] (default: the middle of the line)
      const [la, lb, t] = b.at ?? [b.from, b.to, 0.5];
      const label = () => `${b.label} ${U.lenN(b.d)}`;
      marks.push({ el: this.el('mlabel', label(), b.colour), at: () => drawnAt(la).lerp(drawnAt(lb), t), text: label });
    }
    // beams kept as given: a saved view writes them down again
    return this.add({ kind: 'laser', anchors: [origin, ...ends], origin: this.own(origin), info, beams, lines, marks });
  }

  /** One put in another's place in the list, as the same one. */
  replace(item, by) {
    const at = this.items.indexOf(item);
    this.remove(item);
    this.items.splice(this.items.indexOf(by), 1);
    this.items.splice(at, 0, by);
    by.id = item.id;
  }

  remove(item) {
    for (const l of item.lines) { this.overlay.remove(l); l.geometry.dispose(); }
    for (const m of item.marks) m.el.remove();
    this.items = this.items.filter((x) => x !== item);
  }

  clear() { for (const item of [...this.items]) this.remove(item); }

  /** The units changed (units.js): the labels written again. */
  relabel() {
    for (const item of this.items) for (const m of item.marks) if (m.text) m.el.textContent = m.text();
  }

  /** One line of text for the list. */
  describe(item) {
    if (item.kind === 'distance') {
      const [dx, dy, dz] = item.delta.map((v) => U.lenN(Math.abs(v)));
      return { title: U.len(item.d), detail: `ΔX ${dx} · ΔY ${dy} · ΔZ ${dz}` };
    }
    if (item.kind === 'point') {
      if (item.survey) {
        const [e, n, z] = item.survey.map(coord);
        return { title: 'Position (survey)', detail: `E ${e} · N ${n} · Z ${z}` };
      }
      const [x, y, z] = item.at.map(coord);
      return { title: 'Position', detail: `X ${x} · Y ${y} · Z ${z}` };
    }
    const m = (v) => (v == null ? '—' : U.lenN(v));
    const { along, thickness, clear } = item.info;
    return {
      title: 'Laser',
      detail: `${along.map((x) => `${x.name} ${m(x.span)}${x.cut ? ' (to the cut)' : ''}`).join(' · ')} · thickness ${m(thickness)} · clear ${m(clear)} ${U.unitOf('length')}`,
    };
  }

  /** Explode moved elements: move the lines with them. */
  refresh() {
    for (const item of this.items) for (const l of item.lines) this.placeLine(l);
  }

  /** Every frame: dots and labels follow the camera. */
  place(camera, W, H) {
    const v = new THREE.Vector3();
    const put = (el, p, above = false) => {
      v.copy(p).project(camera);
      const show = v.z < 1 && v.x >= -1.2 && v.x <= 1.2 && v.y >= -1.2 && v.y <= 1.2;
      el.style.visibility = show ? '' : 'hidden';
      if (show) {
        const x = ((v.x + 1) / 2) * W, y = ((1 - v.y) / 2) * H;
        el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)${above ? ' translate(-50%, calc(-100% - 10px))' : ' translate(-50%, -50%)'}`;
      }
    };
    for (const item of this.items) for (const m of item.marks) put(m.el, m.at(), m.above);
    if (this.snapAt) put(this.snap, this.snapAt);
    if (this.rubberLabel && this.rubber) put(this.rubberLabel, this.rubber.userData.mid());
  }

  /** The marker under the pointer: a square on a snapped corner, a ring on a surface. */
  preview(anchor, snapped, first = null) {
    this.snap.hidden = !anchor;
    this.snapAt = anchor ? drawnAt(anchor) : null;
    this.snap.classList.toggle('corner', !!snapped);
    if (anchor && first) {
      if (!this.rubber) {
        this.rubber = this.line(DISTANCE_COLOUR, first, anchor);
        this.rubberLabel = this.el('mlabel live', '', DISTANCE_COLOUR);
      }
      this.rubber.userData.ends = [first, anchor];
      this.rubber.userData.mid = () => drawnAt(first).lerp(drawnAt(anchor), 0.5);
      this.placeLine(this.rubber);
      this.rubberLabel.textContent = U.len(realAt(first).distanceTo(realAt(anchor)));
    } else if (this.rubber) {
      this.overlay.remove(this.rubber);
      this.rubber.geometry.dispose();
      this.rubber = null;
      this.rubberLabel.remove();
      this.rubberLabel = null;
    }
  }
}
