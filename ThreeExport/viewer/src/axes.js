// Alignment axes of IFC 4.3 files: the axis drawn over the model, a tick across it at every
// station mark, and the stations as labels (3+800). Read from a file's root extras
// "alignments" (the IFC import writes them, ifc/convert.js); each file's axes follow its
// placement and move. Labels that would overlap one already shown are left out. An axis is
// named by its key (keys.js axisKeys), which views use and a newer IFC keeps.
import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { stationMarks, autoInterval, pointAlong } from './ifc/alignment.js';
import { stationName } from './stations.js';
import { axisKeys } from './keys.js';

export const AXIS_COLOUR = '#d6336c';
const LABEL_GAP = 8;   // px between labels

export class Axes {
  /** overlay: the scene drawn over the model; host: the HTML layer for labels. */
  constructor(overlay, host) {
    this.overlay = overlay;
    this.host = host;
    this.items = [];      // { key, rec, name, station, length, interval, points, along (its file's), group, labels: [{ el, at, end }], on }
    this.material = new LineMaterial({ color: AXIS_COLOUR, linewidth: 2.5, depthTest: false, transparent: true });
    this.tickMaterial = new LineMaterial({ color: AXIS_COLOUR, linewidth: 1.5, depthTest: false, transparent: true });
  }

  setSize(w, h) {
    this.material.resolution.set(w, h);
    this.tickMaterial.resolution.set(w, h);
  }

  /** Draws a file's alignments (none: nothing). */
  add(rec) {
    const all = rec.info?.alignments ?? [];
    const keys = axisKeys(rec.key, all);
    all.forEach((a, i) => {
      if (!(a.points?.length >= 6) || a.along?.length !== a.points.length / 3) return;
      const group = new THREE.Group();
      group.matrixAutoUpdate = false;
      group.renderOrder = 10;
      const line = new Line2(new LineGeometry().setPositions(a.points), this.material);
      line.renderOrder = 10;
      line.computeLineDistances();
      group.add(line);
      const interval = autoInterval(a.length);
      const half = Math.min(20, Math.max(0.5, interval * 0.04));   // tick: this far each side of the axis
      const ticks = [];
      const labels = [];
      stationMarks(a.station, a.length, interval).forEach((m, k) => {
        const { at, dir } = pointAlong(a.points, a.along, m.s);
        // across the axis in plan (the glTF frame is Y up)
        const side = new THREE.Vector3(dir[2], 0, -dir[0]);
        if (side.lengthSq() < 1e-12) side.set(1, 0, 0);
        side.normalize().multiplyScalar(half);
        ticks.push(at[0] - side.x, at[1], at[2] - side.z, at[0] + side.x, at[1], at[2] + side.z);
        const el = document.createElement('div');
        el.className = `axlabel${m.end ? ' end' : ''}`;
        el.style.visibility = 'hidden';   // until the first frame places it
        el.textContent = k === 0 ? `${a.name} ${stationName(m.station)}` : stationName(m.station);
        this.host.appendChild(el);
        labels.push({ el, at: new THREE.Vector3(...at), end: m.end });
      });
      const tickLines = new LineSegments2(new LineSegmentsGeometry().setPositions(ticks), this.tickMaterial);
      tickLines.renderOrder = 10;
      group.add(tickLines);
      this.overlay.add(group);
      const item = {
        key: keys[i], rec, name: a.name, station: a.station, length: a.length, interval, points: a.points, along: a.along, group, labels, on: true,
        get hidden() { return !this.on; }, set hidden(off) { this.on = !off; },   // as a File's: the Look switches it, a step to undo
      };
      this.items.push(item);
      this.follow(rec);
    });
  }

  /** A file moved or was placed again: its axes go with it. */
  follow(rec) {
    for (const it of this.items) {
      if (it.rec !== rec) continue;
      it.group.matrix.copy(rec.root.matrix);
      it.group.updateMatrixWorld(true);
    }
  }

  remove(rec) {
    this.items = this.items.filter((it) => {
      if (it.rec !== rec) return true;
      this.overlay.remove(it.group);
      it.group.traverse((o) => o.geometry?.dispose());
      for (const l of it.labels) l.el.remove();
      return false;
    });
  }

  of(rec) { return this.items.filter((it) => it.rec === rec); }
  get(key) { return this.items.find((it) => it.key === key); }

  /** Shown when ticked and its file is shown. */
  update() {
    for (const it of this.items) {
      const show = it.on && !it.rec.hidden;
      it.group.visible = show;
      for (const l of it.labels) if (!show) l.el.style.visibility = 'hidden';
    }
  }

  /** The shown axis passing nearest (x, y) on the screen (px from the top left of a W × H view), within px; null. */
  at(camera, x, y, W, H, px) {
    const v = new THREE.Vector3();
    let best = null, least = px;
    for (const it of this.items) {
      if (!it.group.visible) continue;
      let prev = null;
      for (let i = 0; i < it.points.length; i += 3) {
        v.set(it.points[i], it.points[i + 1], it.points[i + 2]).applyMatrix4(it.group.matrixWorld).project(camera);
        const q = Math.abs(v.z) < 1 ? [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H] : null;
        if (q && prev) {
          const dx = q[0] - prev[0], dy = q[1] - prev[1], l2 = dx * dx + dy * dy;
          const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - prev[0]) * dx + (y - prev[1]) * dy) / l2)) : 0;
          const d = Math.hypot(x - prev[0] - dx * t, y - prev[1] - dy * t);
          if (d < least) { least = d; best = it; }
        }
        prev = q;
      }
    }
    return best;
  }

  /** The box of the shown axes, in viewer space. */
  box() {
    const box = new THREE.Box3();
    for (const it of this.items) if (it.group.visible) box.expandByObject(it.group);
    return box;
  }

  /** Every frame: the labels follow the camera; one that would overlap a label already placed waits. */
  place(camera, W, H) {
    const v = new THREE.Vector3();
    const placed = [];
    for (const it of this.items) {
      if (!it.group.visible) continue;
      // the ends first, then the marks in order
      const order = [...it.labels.filter((l) => l.end), ...it.labels.filter((l) => !l.end)];
      for (const l of order) {
        v.copy(l.at).applyMatrix4(it.group.matrixWorld).project(camera);
        const inView = v.z < 1 && v.x >= -1.1 && v.x <= 1.1 && v.y >= -1.1 && v.y <= 1.1;
        let show = inView;
        let x = 0, y = 0, w = 0, h = 0;
        if (show) {
          x = ((v.x + 1) / 2) * W;
          y = ((1 - v.y) / 2) * H;
          w = l.w ??= l.el.offsetWidth || 60;
          h = l.h ??= l.el.offsetHeight || 18;
          const r = [x + 6, y - h - 6, x + 6 + w, y - 6];
          show = !placed.some((p) => r[0] < p[2] + LABEL_GAP && p[0] < r[2] + LABEL_GAP && r[1] < p[3] + LABEL_GAP && p[1] < r[3] + LABEL_GAP);
          if (show) placed.push(r);
        }
        l.el.style.visibility = show ? '' : 'hidden';
        if (show) l.el.style.transform = `translate(${Math.round(x + 6)}px, ${Math.round(y - h - 6)}px)`;
      }
    }
  }

  /** For tests: each axis and its labels as shown. */
  list() {
    return this.items.map((it) => ({
      key: it.key, file: it.rec.key, name: it.name, station: it.station, length: it.length, interval: it.interval,
      shown: it.group.visible, labels: it.labels.map((l) => l.el.textContent), labelsShown: it.labels.filter((l) => l.el.style.visibility !== 'hidden').length,
    }));
  }
}
