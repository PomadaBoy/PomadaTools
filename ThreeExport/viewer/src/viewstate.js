// The View state (see CONTEXT.md, View): what a View remembers, as plain data a page can save.
// Each feature of the viewer has one entry here (viewFeatures): how its state is saved, taken
// back, cleared by Whole model, described in the list of views, and which Files it names.
// A View is shown in one pass: every feature takes its state, the scene is drawn once, then
// the camera flies and the selection comes back (they need what is shown).
//
// The saved format (README, "File format") is the features' keys together:
//   filter     { search, combine, mode, rules: [{ name, op, value }], excluded: { facet: [values] } }
//   ghostRest  the Ghost cube
//   grid       true when the grid shows
//   parts      Parts visibility: 'parts', 'original' or 'both' (only in a scene with Zones)
//   colour     { field, kind, colours: { value: '#rrggbb' }, transparency?: { value: percent 1-90 } }, or null
//   hidden, off, isolated   Element keys hidden by hand, in unticked legend rows, isolated (or null)
//   cuts       { planes: [{ base, normal, offset, size, snug? }], box: { min, max, angle, snug? } or null }
//              (snug: snapped onto the model, clipping 1 mm past it: true for a plane, the sides
//              ['y:max', ...] for the box; cuts.js SNUG)
//   explode    { mode, amount }
//   measures   [{ kind, anchors: [{ k: Element key or null, p }], beams?, info? }]
//   qto        { open, spec, scope }
//   files      { hidden: [File entries] }   (only with more than one File)
//   axes       { off: [axis keys] }         (only when some are switched off)
//   clash      { check, a, b }   the Clash looked at: its check's id, its Elements' keys (only while one is)
//   camera     { position, target }, viewer metres (null in Whole model: fitted)
//   selected   an Element key, a list of them when several are selected (the current one last), or null
// A View without a feature's keys leaves that feature as it is, except two. The axes: a View with
// none switched off turns them all on. The Clash: a View with none ends the one looked at, whose
// Ghosts would hide what the View is of.

import * as THREE from 'three';
import { readFilter } from './filter.js';
import { fileOfKey } from './keys.js';
import { qtoSpec } from './qto.js';

/**
 * features: in the order they take a View (and describe it):
 *   [{ name, save, set?, show?, home?, describe?, only?, take?, give? }]
 *   save()             its keys of what is shown now
 *   set(s, { start })  takes its keys from View s, before the scene is drawn; true when s had them; start: the page opens on it
 *   show(s, opts)      after the scene is drawn (the camera, the selection)
 *   home()             its keys of the Whole model (none: Whole model leaves it as it is)
 *   describe(s)        words for the list of views
 *   only(s, present)   leaves out of s (a copy, changed in place) what names a File not in present
 *   take(key)          its share of what is shown that is on the File with entry `key`
 *   give(share)        puts back what take gave (the File is in the scene again)
 * draw(changed, { animate }): draws the scene once after a View was taken; changed: the names
 * of the features whose set() returned true.
 */
export class ViewState {
  constructor(features, { draw = () => {} } = {}) {
    this.features = features;
    this.draw = draw;
  }

  /** What is shown now, as a View's state. */
  capture() {
    return Object.assign({}, ...this.features.map((f) => f.save()));
  }

  /** The Whole model. */
  home() {
    return Object.assign({}, ...this.features.map((f) => f.home?.() ?? {}));
  }

  /**
   * Shows View s: every feature takes its state, the scene is drawn once. animate: fly the camera there. start: the page
   * opens on it, its Files and axes as they were left: no step to undo.
   */
  apply(s, { animate = true, start = false } = {}) {
    if (!s || typeof s !== 'object') return;
    const changed = new Set();
    for (const f of this.features) if (f.set?.(s, { start })) changed.add(f.name);
    this.draw(changed, { animate });
    for (const f of this.features) f.show?.(s, { animate });
  }

  /** A few words on what View s holds, for the list. */
  describe(s) {
    return this.features.flatMap((f) => f.describe?.(s) ?? []).join(' · ') || 'camera only';
  }

  /** View s with only the Files whose entries are in `present` (a Set): a copy. */
  only(s, present) {
    if (!s || typeof s !== 'object') return s;
    const out = JSON.parse(JSON.stringify(s));
    for (const f of this.features) f.only?.(out, present);
    return out;
  }

  /** What is set up on the File with entry `key`, to give back when it comes into the scene again. */
  take(key) {
    return Object.fromEntries(this.features.filter((f) => f.take).map((f) => [f.name, f.take(key)]));
  }

  /** Gives a File what take() took from it. */
  give(share) {
    for (const f of this.features) if (f.give && share?.[f.name] !== undefined) f.give(share[f.name]);
  }
}

const finite = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);
const EXPLODE_MODES = ['centre', 'vertical', 'category'];

/** Whether key `k` (an Element or axis key) is on a File not in `present`. */
const absent = (k, present) => { const f = fileOfKey(k); return f !== null && !present.has(f); };
const onlyIn = (list, present) => list.filter((k) => !absent(k, present));

/** A measurement as saved data: its anchors by Element key and point; a laser's beams by anchor. */
export function measureOut(item) {
  const out = { kind: item.kind, anchors: item.anchors.map((a) => ({ k: a.e ? a.e.key : null, p: a.local.toArray() })) };
  if (item.kind === 'laser') {
    const k = (a) => item.anchors.indexOf(a);
    out.beams = item.beams.map((b) => ({
      label: b.label, colour: b.colour, d: b.d, from: k(b.from), to: k(b.to), at: b.at ? [k(b.at[0]), k(b.at[1]), b.at[2]] : null,
      ...(b.bent ? { bent: true } : {}),
    }));
    out.info = item.info;
    if (item.stale) out.stale = true;
  }
  return out;
}

/**
 * Saved measurements after a File moved: its points go with it (change: a Matrix4 in the scene's
 * frame), and every laser is to be taken again (stale): what is in its way may have moved. True
 * when there was one to change.
 */
export function moveMeasures(list, { key, change }) {
  let any = false;
  const p = new THREE.Vector3();
  for (const m of Array.isArray(list) ? list : []) {
    m.anchors?.forEach((a, i) => {
      if (fileOfKey(a.k) !== key) return;
      a.p = p.fromArray(a.p).applyMatrix4(change).toArray();
      if (i === 0 && m.info?.n) m.info = { ...m.info, n: p.fromArray(m.info.n).transformDirection(change).toArray() };
      any = true;
    });
    if (m.kind === 'laser') any = m.stale = true;
  }
  return any;
}

/** Adds saved measurement m to `measure` (measure.js); its Elements found by key in byKey (none: a free point). */
export function measureIn(m, measure, byKey) {
  const a = (m.anchors ?? []).map((o) => ({
    e: typeof o.k === 'string' ? byKey.get(o.k) ?? null : null, local: new THREE.Vector3().fromArray(o.p),
  }));
  if (m.kind === 'distance' && a.length === 2) measure.addDistance(a[0], a[1]);
  else if (m.kind === 'point' && a.length === 1) measure.addPoint(a[0]);
  else if (m.kind === 'laser' && a.length && Array.isArray(m.beams)) {
    const beams = m.beams.filter((b) => a[b.from] && a[b.to]).map((b) => ({
      label: b.label, colour: b.colour, d: b.d, from: a[b.from], to: a[b.to],
      at: b.at && a[b.at[0]] && a[b.at[1]] ? [a[b.at[0]], a[b.at[1]], b.at[2]] : undefined, bent: b.bent === true,
    }));
    const item = measure.addLaser(a[0], beams, m.info ?? null);
    if (m.stale && item) item.stale = true;
  }
}

/**
 * The viewer's features, in the order they take a View. v: the live state they keep and what
 * they need from the viewer:
 *   camera, controls       the camera and its target (controls.target)
 *   fly(position, target, animate)   puts the camera there; fitAll(animate): the whole scene in view
 *   explode                { mode, f }
 *   filter, facets         the filter (filter.js emptyFilter) and its facets [{ key }]
 *   resultMode             { get(), set(mode) }: the filter's Isolate or Hide matching
 *   look                   the Look (look.js)
 *   lookLater(share)       what give() could not find yet: { hidden, off, isolated } as Element keys
 *                          (of Parts and Areas, which are made after their File's Elements)
 *   colour                 { field, kind }; pickedColours: { get(), set(colours) } for the field;
 *                          pickedTransparency: { get(), set(transparencies) } the same, value -> percent
 *   cuts                   the Cuts (cuts.js)
 *   measure()              the Measure (measure.js), or null before it is set up;
 *                          measuresShown(): its list was replaced (the panel shows it)
 *   qto                    { spec, scope }; qtoOpen: { get(), set(open) }
 *   models                 the Files in the scene, in order ({ key, hidden })
 *   axes                   the Axes (axes.js): items [{ key, rec, on }]
 *   byKey                  Element key -> Element ({ key, model: { key } })
 *   selection              { get(): [Element], set([Element]) }: the Selection, the current one last
 *   grid                   { get(), set(shown) }: the grid
 *   clash                  { get(): the Clash looked at as saved, or null; set(that): none (null)
 *                          ends it; show(that) } (clashpanel.js)
 */
export function viewFeatures(v) {
  const elementsOf = (list) => (Array.isArray(list) ? list.map((k) => (typeof k === 'string' ? v.byKey.get(k) : null)).filter(Boolean) : []);
  const keys = (list) => list.map((e) => e.key);
  const f = v.filter;
  const savedMeasures = () => (v.measure() ? v.measure().items.map(measureOut) : []);
  const showMeasures = (list) => {
    const m = v.measure();
    m.clear();
    for (const x of list) measureIn(x, m, v.byKey);
    v.measuresShown?.();
  };
  const axesOff = () => v.axes.items.filter((a) => !a.on).map((a) => a.key);
  /** Whether View s has a File off (null: it says nothing of Files), and an axis. */
  const fileOff = (s, r) => (Array.isArray(s.files?.hidden) ? s.files.hidden.includes(r.key) : null);
  const axisOff = (s, a) => Array.isArray(s.axes?.off) && s.axes.off.includes(a.key);
  /** The Files and the axes that View s switches off or on (below, files and axes): they are in the Look's step. */
  const switched = (s) => [...v.models.filter((r) => { const off = fileOff(s, r); return off !== null && off !== !!r.hidden; }), ...v.axes.items.filter((a) => axisOff(s, a) === a.on)];

  return [
    {
      // before the others: with it ended, the scene is as they left it
      name: 'clash',
      save: () => { const c = v.clash?.get(); return c ? { clash: c } : {}; },
      set: (s) => v.clash?.set(s.clash ?? null) ?? false,
      show: (s) => { if (s.clash) v.clash?.show(s.clash); },
      describe: (s) => (s.clash ? ['clash'] : []),
      only(s, present) { if (s.clash && (absent(s.clash.a, present) || absent(s.clash.b, present))) delete s.clash; },
    },
    {
      name: 'filter',
      save: () => ({
        filter: {
          search: f.search, combine: f.combine, mode: v.resultMode.get(),
          rules: f.rules.map((r) => ({ name: r.name, op: r.op, value: r.value })),
          excluded: Object.fromEntries(v.facets.map((x) => [x.key, [...f.excluded[x.key]]])),
        },
      }),
      set(s) {
        if (!s.filter) return false;
        const x = s.filter;
        readFilter(x, f);
        v.resultMode.set(x.mode === 'hide' ? 'hide' : 'isolate');
        if (x.mode === 'ghost') v.look.setGhostCube(true);   // views from before the Ghost cube
        return true;
      },
      home: () => ({ filter: { search: '', combine: 'and', mode: v.resultMode.get(), rules: [], excluded: {} } }),
      describe(s) {
        const x = s.filter;
        return x && (x.search?.trim() || x.rules?.some((r) => r.name) || Object.values(x.excluded ?? {}).some((l) => l.length)) ? ['filter'] : [];
      },
    },
    {
      name: 'ghost',
      save: () => ({ ghostRest: v.look.ghostCube }),
      set(s) {
        if (typeof s.ghostRest !== 'boolean') return false;
        v.look.setGhostCube(s.ghostRest);
        return true;
      },
    },
    {
      // Whole model leaves it as it is, like the cube
      name: 'grid',
      save: () => ({ grid: v.grid.get() }),
      set(s) {
        if (typeof s.grid !== 'boolean') return false;
        v.grid.set(s.grid);
        return true;
      },
    },
    {
      // before the Look: which of a cut Element and its Parts are in the scene
      name: 'parts',
      save: () => { const m = v.parts?.get(); return m ? { parts: m } : {}; },
      set(s) {
        if (!v.parts || typeof s.parts !== 'string') return false;
        v.parts.set(s.parts);
        return true;
      },
      describe: (s) => (s.parts === 'original' ? ['original elements'] : s.parts === 'both' ? ['parts and originals'] : []),
    },
    {
      name: 'colour',
      save() {
        const field = v.colour.field.trim();
        if (!field) return { colour: null };
        const transparency = { ...(v.pickedTransparency?.get() ?? {}) };
        return { colour: { field, kind: v.colour.kind, colours: { ...v.pickedColours.get() }, ...(Object.keys(transparency).length ? { transparency } : {}) } };
      },
      set(s) {
        if (!('colour' in s)) return false;
        v.colour.field = s.colour?.field ? String(s.colour.field) : '';
        v.colour.kind = ['values', 'range'].includes(s.colour?.kind) ? s.colour.kind : 'auto';
        // the colours and transparencies as they were when the view was saved (not remembered in this browser)
        if (v.colour.field.trim()) {
          v.pickedColours.set(s.colour?.colours);
          v.pickedTransparency?.set(s.colour?.transparency);
        }
        return true;
      },
      home: () => ({ colour: null }),
      describe: (s) => (s.colour ? [`colour: ${s.colour.field}`] : []),
    },
    {
      name: 'look',
      save() {
        const { hidden, off, isolated } = v.look.snapshot();
        return { hidden: keys(hidden), off: keys(off), isolated: isolated && keys(isolated) };
      },
      set(s, { start = false } = {}) {
        const has = !!(s.hidden || s.off || 'isolated' in s);
        // isolated, but none of them in the scene: Isolate is off rather than everything hidden
        const iso = Array.isArray(s.isolated) ? elementsOf(s.isolated) : null;
        const look = has ? { hidden: elementsOf(s.hidden), off: elementsOf(s.off), isolated: iso && (iso.length || !s.isolated.length) ? iso : null } : v.look.snapshot();
        // a step to undo only when the view changes what is hidden or isolated, or switches a File or an axis
        v.look.restore(look, start ? [] : switched(s));
        return has;
      },
      home: () => ({ hidden: [], off: [], isolated: null }),
      describe: (s) => [...(s.isolated ? ['isolated'] : []), ...(s.hidden?.length || s.off?.length ? ['hidden'] : [])],
      only(s, present) {
        if (Array.isArray(s.hidden)) s.hidden = onlyIn(s.hidden, present);
        if (Array.isArray(s.off)) s.off = onlyIn(s.off, present);
        if (Array.isArray(s.isolated)) {
          const kept = onlyIn(s.isolated, present);
          s.isolated = kept.length || !s.isolated.length ? kept : null;   // only absent Files' Elements were isolated
        }
      },
      // hidden by hand, in unticked legend rows, isolated (alone: only the File's Elements were,
      // so Isolate ends without them and starts again with them)
      take(key) {
        const mine = (e) => e.model.key === key;
        const { hidden, off, isolated } = v.look.snapshot();
        return {
          hidden: keys(hidden.filter(mine)), off: keys(off.filter(mine)),
          isolated: keys((isolated ?? []).filter(mine)), alone: !!isolated?.length && isolated.every(mine),
        };
      },
      // its isolated ones join Isolate if it is on, or was ended by them going
      give(share) {
        const all = { hidden: share.hidden, off: share.off, isolated: v.look.summary().isolated !== null || share.alone ? share.isolated : [] };
        // its Parts and Areas are made anew: those of these keys now, if any, are the ones that went
        const here = (list) => elementsOf(list).filter((e) => !e.part && !e.area), now = Object.fromEntries(Object.entries(all).map(([k, list]) => [k, here(list)]));
        v.look.admit(now);
        v.lookLater?.(Object.fromEntries(Object.entries(all).map(([k, list]) => [k, (list ?? []).filter((x) => !now[k].some((e) => e.key === x))])));
      },
    },
    {
      name: 'cuts',
      save: () => ({
        cuts: {
          planes: v.cuts.items.map((i) => ({ base: i.base.toArray(), normal: i.normal.toArray(), offset: i.offset, size: i.size, ...(i.snug ? { snug: true } : {}) })),
          box: v.cuts.box ? {
            min: v.cuts.box.box.min.toArray(), max: v.cuts.box.box.max.toArray(), angle: v.cuts.box.angle,
            ...(v.cuts.boxSnug().length ? { snug: v.cuts.boxSnug() } : {}),
          } : null,
        },
      }),
      set(s) {
        if (!s.cuts) return false;
        v.cuts.clear();
        for (const p of s.cuts.planes ?? []) {
          if (!finite(p.base, 3) || !finite(p.normal, 3)) continue;
          const item = v.cuts.addPlane(new THREE.Vector3().fromArray(p.base), new THREE.Vector3().fromArray(p.normal), Number(p.size) || 1);
          v.cuts.setOffset(item, Number(p.offset) || 0, p.snug === true);
        }
        const b = s.cuts.box;
        if (b && finite(b.min, 3) && finite(b.max, 3)) {
          v.cuts.setBox(new THREE.Box3(new THREE.Vector3().fromArray(b.min), new THREE.Vector3().fromArray(b.max)), Number(b.angle) || 0,
            { snug: Array.isArray(b.snug) ? b.snug.map(String) : [] });
        }
        return true;
      },
      home: () => ({ cuts: { planes: [], box: null } }),
      describe(s) {
        const n = (s.cuts?.planes?.length ?? 0) + (s.cuts?.box ? 1 : 0);
        if (!n) return [];
        return [s.cuts.box ? (n > 1 ? `box + ${n - 1} cut${n > 2 ? 's' : ''}` : 'box') : `${n} cut${n > 1 ? 's' : ''}`];
      },
    },
    {
      name: 'explode',
      save: () => ({ explode: { mode: v.explode.mode, amount: v.explode.f } }),
      set(s) {
        if (!s.explode) return false;
        v.explode.mode = EXPLODE_MODES.includes(s.explode.mode) ? s.explode.mode : 'centre';
        v.explode.f = THREE.MathUtils.clamp(Number(s.explode.amount) || 0, 0, 1);
        return true;
      },
      home: () => ({ explode: { mode: v.explode.mode, amount: 0 } }),
      describe: (s) => (s.explode?.amount > 0 ? ['exploded'] : []),
    },
    {
      name: 'measures',
      save: () => ({ measures: savedMeasures() }),
      set(s) {
        if (!s.measures || !v.measure()) return false;
        showMeasures(s.measures);
        return true;
      },
      home: () => ({ measures: [] }),
      describe: (s) => (s.measures?.length ? [`${s.measures.length} measure${s.measures.length > 1 ? 's' : ''}`] : []),
      only(s, present) {
        if (Array.isArray(s.measures)) s.measures = s.measures.filter((m) => !(m.anchors ?? []).some((a) => absent(a.k, present)));
      },
      // those with a point on the File, with their place in the list
      take: (key) => savedMeasures().map((m, at) => ({ at, m })).filter(({ m }) => m.anchors.some((a) => fileOfKey(a.k) === key)),
      // back at their places in the list
      give(share) {
        if (!v.measure() || !share.length) return;
        const list = savedMeasures();
        for (const { at, m } of [...share].sort((a, b) => a.at - b.at)) list.splice(Math.min(at, list.length), 0, m);
        showMeasures(list);
      },
    },
    {
      name: 'qto',
      save: () => ({ qto: { open: v.qtoOpen.get(), spec: JSON.parse(JSON.stringify(v.qto.spec)), scope: v.qto.scope } }),
      set(s) {
        const spec = qtoSpec(s.qto?.spec);   // saved before Count could move: Count first
        if (!spec) return false;
        v.qto.spec = spec;
        v.qto.scope = s.qto.scope === 'all' ? 'all' : 'visible';
        v.qtoOpen.set(!!s.qto.open);
        return true;
      },
      describe: (s) => (s.qto?.open ? ['quantities'] : []),
    },
    {
      name: 'files',
      save: () => ({ files: { hidden: v.models.filter((r) => r.hidden).map((r) => r.key) } }),
      set(s) {
        if (!Array.isArray(s.files?.hidden)) return false;
        for (const r of v.models) r.hidden = fileOff(s, r);
        return true;
      },
      only(s, present) {
        if (Array.isArray(s.files?.hidden)) s.files.hidden = s.files.hidden.filter((k) => present.has(k));
      },
    },
    {
      name: 'axes',
      save: () => { const off = axesOff(); return off.length ? { axes: { off } } : {}; },
      set(s) {
        for (const a of v.axes.items) a.on = !axisOff(s, a);
        return true;
      },
      // Whole model leaves them as they are, like the Files' eyes
      home: () => ({ axes: { off: axesOff() } }),
      only(s, present) {
        if (Array.isArray(s.axes?.off)) s.axes.off = s.axes.off.filter((k) => present.has(String(k).split(':')[0]));
      },
      take: (key) => v.axes.items.filter((a) => a.rec.key === key && !a.on).map((a) => a.key),
      give(off) {
        for (const a of v.axes.items) if (off.includes(a.key)) a.on = false;
      },
    },
    {
      name: 'camera',
      save: () => ({ camera: { position: v.camera.position.toArray(), target: v.controls.target.toArray() } }),
      home: () => ({ camera: null }),
      // last but the selection: fitting the whole scene uses what is shown
      show(s, { animate }) {
        if (s.camera && finite(s.camera.position, 3) && finite(s.camera.target, 3)) {
          v.fly(new THREE.Vector3().fromArray(s.camera.position), new THREE.Vector3().fromArray(s.camera.target), animate);
        } else if (s.camera === null) {
          v.fitAll(animate);
        }
      },
    },
    {
      name: 'selected',
      // one Element as its key (as Views saved before several could be selected), several as a list
      save() {
        const list = v.selection.get();
        return { selected: list.length > 1 ? keys(list) : list[0]?.key ?? null };
      },
      set() { v.selection.set([]); return false; },
      home: () => ({ selected: null }),
      // selected again when they are shown
      show(s) {
        const list = elementsOf(Array.isArray(s.selected) ? s.selected : [s.selected]).filter((e) => v.look.of(e) === 'shown');
        if (list.length) v.selection.set(list);
      },
      only(s, present) {
        if (Array.isArray(s.selected)) s.selected = onlyIn(s.selected, present);
        else if (absent(s.selected, present)) s.selected = null;
      },
    },
  ];
}
