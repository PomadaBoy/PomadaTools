// The Look of every Element (see CONTEXT.md): Hidden, Ghost or shown. The Look order decides
// when several things apply. Hidden wins: by Hide, by Hide matching, or because the Element's
// File is switched off. Left out comes next: outside the filter's Isolate, isolated away, or in
// an unticked colour legend row. A Left out Element is Hidden, or a Ghost when the Ghost cube is
// on. Last, an Element with no value for the colour is drawn grey, or a Ghost with the cube on.
//
// While a Clash is looked at (setFocus), its two Elements show whatever hid them or left them out,
// each in its clash colour, and everything else that shows is a Ghost.
//
// The colour comes next in the Look order: the clash colour, colour by parameter, or the
// Element's own colour.
// A colour by parameter can be see-through (its Transparency, picked in the legend with the
// colour). Highlighted (the selected Element, the take-off row clicked last) tints it blue and
// draws it as see-through as every Highlighted one; a Ghost is never Highlighted.
//
// The Look keeps what was hidden by hand (Hide, Isolate, unticked legend rows) and the steps to
// undo it. Other parts of the viewer tell it what they decide: the filter (which Elements match,
// on e.match, and whether it isolates or hides them), whether each File is switched off (on
// e.model.hidden; switched in the Tree, the Look sets it, as a step to undo), colour by parameter
// (each mesh's colour, and which Elements have no value for it), and what is Highlighted. The Look
// draws the result through its draw adapter (batches.js).
//
// Parts (CONTEXT.md, Part) have a Look of their own, as in Revit: setPartsAndAreas() gives them, and the
// Look takes each one as it takes an Element. An Element hidden by Hide hides its Parts with it, so
// it stays hidden when a Zone cuts it. Parts visibility decides which of a cut Element
// and its Parts are in the scene at all: the one that is not has `absent` set, and is Hidden.

const UNDO_STEPS = 50;

/** Whether two snapshots hide and isolate the same. */
function sameView(a, b) {
  const same = (x, y) => x === y || (!!x && !!y && x.length === y.length && new Set([...x, ...y]).size === new Set(x).size);
  return same(a.hidden, b.hidden) && same(a.off, b.off) && same(a.isolated, b.isolated);
}

export class Look {
  /**
   * elements: the scene's Elements, in order. This is the viewer's own list; the Look reads it
   * and never changes it. Each one has { i, meshes, lines?, model: { hidden }, match }; lines: a
   * drawing's line and point objects, drawn like its meshes.
   * draw(mesh, look): draws one mesh (or line or point object) as look = { visible, ghost, colour, alpha, highlighted } says.
   *   colour: '#rrggbb' from colour by parameter, or null for the mesh's own colour. alpha: how
   *   solid that colour is, 1 (solid) down to 0.1 (see-through); 1 for a Ghost. The look object
   *   is reused for the next mesh, so draw must not keep it.
   * onDraw(): called once after the Look has drawn, so the frame is drawn again.
   * colourOf(e, mesh): colour by parameter's colour for that mesh, '#rrggbb', or null when it is off.
   * alphaOf(e, mesh): how solid that colour is (1 - its Transparency), 1 when it is off.
   * noColour(e): true when colour by parameter is on and e has no value for it.
   * find(key), findFile(key): the Element, Part or Area, or the File or axis, with that key now; null: none. For what
   *   is kept by key about one that left the scene (remove).
   */
  constructor(elements, {
    draw = () => {}, onDraw = () => {}, colourOf = () => null, alphaOf = () => 1, noColour = () => false, ghostCube = false,
    find = () => null, findFile = () => null,
  } = {}) {
    this.elements = elements;
    this._draw = draw;
    this._onDraw = onDraw;
    this._colourOf = colourOf;
    this._alphaOf = alphaOf;
    this._noColour = noColour;
    this._find = find;
    this._findFile = findFile;
    this._ghostCube = !!ghostCube;
    this._filter = { active: false, mode: 'isolate' };
    this._highlighted = new Set();
    this._hidden = new Set();      // hidden by hand
    this._off = new Set();         // unticked in the colour legend
    this._rowsGone = new Set();    // the legend's rows that were unticked when they went, by name (follow)
    this._isolated = null;         // when set, only these can show
    this._only = null;             // the same, as the last refresh() took it (_isolatedHere)
    this._focus = null;            // the Clash looked at: Element -> { colour, alpha }
    this._undo = [];
    this.onStep = null;            // called for each step to undo (the viewer's one Undo history)
    this._looks = new Map();       // Element -> 'hidden' | 'ghost' | 'shown', from the last refresh()
    this._drawn = { visible: true, ghost: false, colour: null, alpha: 1, highlighted: false };
    this.partsAndAreas = [];
  }

  /** The Parts (partscene.js) and Areas (areascene.js) in the scene, each with a Look of its own. Call refresh() afterwards. */
  setPartsAndAreas(list) { this.partsAndAreas = list; this._backAgain(); }

  /** The Elements, then the Parts and Areas. */
  *_all() {
    yield* this.elements;
    yield* this.partsAndAreas;
  }

  // ---------- what the rest of the viewer decides ----------

  get ghostCube() { return this._ghostCube; }
  setGhostCube(on) { this._ghostCube = !!on; }

  /** The filter: whether it is on, and whether it isolates the matching Elements or hides them. */
  setFilter({ active, mode }) {
    this._filter = { active: !!active, mode: mode === 'hide' ? 'hide' : 'isolate' };
  }

  /** The Highlighted Elements: the selected one and the take-off row's. Draws those that change. */
  setHighlighted(list) {
    const next = new Set(list);
    let drawn = false;
    for (const e of this._highlighted) if (!next.has(e)) { this._drawElement(e, false); drawn = true; }
    for (const e of next) if (!this._highlighted.has(e)) { this._drawElement(e, true); drawn = true; }
    this._highlighted = next;
    if (drawn) this._onDraw();
  }

  /** The Clash looked at: its Elements, a Map of Element -> { colour: '#rrggbb', alpha }; null ends it. Call refresh() afterwards. */
  setFocus(map) { this._focus = map?.size ? map : null; }
  get focused() { return !!this._focus; }
  /** An Element's clash colour; a Part has its Element's. */
  _clash(e) { return this._focus ? this._focus.get(e) ?? (e.part ? this._focus.get(e.of) : undefined) : undefined; }

  /** Colour by parameter changed its colours (a colour picked, the theme): draws every Element again. */
  recolour() {
    for (const e of this._all()) this._drawElement(e);
    this._onDraw();
  }

  // ---------- the Look of every Element ----------

  /**
   * An Element's Look: 'hidden', 'ghost' or 'shown'. Only a shown Element can be clicked, and
   * only shown Elements count for zooming to and for the take-off of what is visible. An
   * Element added since the last refresh() is shown.
   */
  of(e) { return this._looks.get(e) ?? 'shown'; }

  /** Decides every Element's Look and draws it. */
  refresh() {
    this._only = this._isolatedHere();
    for (const e of this._all()) {
      this._looks.set(e, this._decide(e));
      this._drawElement(e);
    }
    this._onDraw();
  }

  /** Decides and draws these again, and nothing else: Areas just marked or drawn anew. */
  refreshThese(list) {
    this._only = this._isolatedHere();
    for (const e of list) {
      this._looks.set(e, this._decide(e));
      this._drawElement(e);
    }
    this._onDraw();
  }

  /** The Look order: Hidden, then Left out, then no value for the colour. */
  _decide(e) {
    if (this._focus) {
      if (this._clash(e)) return e.absent ? 'hidden' : 'shown';
      if (e.area) return 'hidden';   // (on the face of one of the two it would cover its colour)
      return this._own(e) === 'hidden' ? 'hidden' : 'ghost';
    }
    return this._own(e);
  }
  _own(e) {
    if (this._hiddenOnPurpose(e)) return 'hidden';
    if (this._leftOut(e)) return this._ghostCube ? 'ghost' : 'hidden';
    if (this._ghostCube && this._noColour(e)) return 'ghost';
    return 'shown';
  }

  _drawElement(e, highlighted = this._highlighted.has(e)) {
    const look = this.of(e);
    const d = this._drawn;
    d.visible = look !== 'hidden';
    d.ghost = look === 'ghost';
    d.highlighted = !d.ghost && highlighted;
    const clash = d.ghost ? undefined : this._clash(e);
    // its faces, and the lines and points of a Drawing's
    for (const list of [e.meshes, e.lines ?? []]) {
      for (const m of list) {
        d.colour = d.ghost ? null : clash ? clash.colour : this._colourOf(e, m);
        d.alpha = d.ghost ? 1 : clash ? clash.alpha : this._alphaOf(e, m);
        this._draw(m, d);
      }
    }
    // the edges of an Area cut by lines: shown with it, in a colour of their own
    d.colour = null;
    d.alpha = 1;
    for (const m of e.outline ?? []) this._draw(m, d);
  }

  _hiddenOnPurpose(e) {
    return !!e.model?.hidden || !!e.absent || this._hiddenItself(e) || (!!e.area && this._hostHidden(e.on));
  }
  _hiddenItself(e) {
    const f = this._filter;
    return this._byHide(e) || (f.active && f.mode === 'hide' && !!e.match);
  }
  /** Hidden by Hide: it, or the Element a Part is of. */
  _byHide(e) { return this._hidden.has(e) || (!!e.part && this._hidden.has(e.of)); }
  /** What an Area is on is hidden on purpose: that Element or Part; the one not in the scene, by its Parts (all of them) or its Element. */
  _hostHidden(on) {
    if (!on.absent) return this._hiddenItself(on);
    return on.part ? this._hiddenItself(on.of) : !!on.parts?.length && on.parts.every((p) => this._hiddenItself(p));
  }

  _leftOut(e) {
    const f = this._filter;
    return (f.active && f.mode === 'isolate' && !e.match) || this._isolatedAway(e) || this._off.has(e);
  }

  /** Isolate on, and e not isolated: neither it nor (a Part, an Area) its Element or the Part it is on, which isolate it with them. */
  _isolatedAway(e, only = this._only) {
    return only != null && !only.has(e) && !((e.part || e.area) && (only.has(e.of) || only.has(e.on)));
  }

  /** Hidden by hand: by Hide, isolated away, or in an unticked colour legend row. */
  handHidden(e) { return this._byHide(e) || this._off.has(e) || this._isolatedAway(e, this._isolatedHere()); }

  // A Part whose Zone is gone has `gone` set and stays in what is kept here, so Undo of the Zone brings
  // it back as it was (away). So does what left the scene with its File, or a Version of it, by its key (remove).
  // Until they are back they do not count.
  _isAway(e) { return typeof e === 'string' || !!e.gone; }
  _here(set) { return [...set].filter((e) => !this._isAway(e)); }
  /** Changes every set kept, now and in the steps to undo: change(set) gives the set to keep. */
  _changeSets(change) {
    const of = (x) => { x.hidden = change(x.hidden); x.off = change(x.off); x.isolated = x.isolated && change(x.isolated); return x; };
    const now = of({ hidden: this._hidden, off: this._off, isolated: this._isolated });
    this._hidden = now.hidden;
    this._off = now.off;
    this._isolated = now.isolated;
    for (const u of this._undo) of(u);
  }
  /** What is kept by key and in the scene again is that Element, Part or Area from now on. */
  _backAgain() {
    const now = (x) => (typeof x === 'string' ? this._find(x) : null) ?? x;
    this._changeSets((set) => ([...set].some((x) => now(x) !== x) ? new Set([...set].map(now)) : set));
  }
  /** The isolated ones, or null when Isolate is off: also when all it was for are gone. */
  _isolatedHere() {
    const only = this._isolated;
    if (only) for (const e of only) if (!this._isAway(e)) return only;
    return only?.size ? null : only;
  }

  // ---------- hidden by hand, and Undo ----------
  // Each change below is one step that Undo takes back. Call refresh() afterwards.

  hide(list) {
    this._remember();
    for (const e of list) this._hidden.add(e);
  }

  /** Unticked in the colour legend: Hidden, or a Ghost with the Ghost cube on. */
  leaveOut(list) {
    this._remember();
    for (const e of list) this._off.add(e);
  }

  /** Only these can show; any of them hidden by Hide show again. files: those switched off that it switches on with it. */
  isolate(list, files = []) {
    this._remember(files);
    for (const f of files) f.hidden = false;
    this._isolated = new Set(list);
    this._unhide(list);
  }

  /** Switches a File ({ hidden }), or an alignment's axis (axes.js), off or on; what is hidden by hand in it stays so. False, and no step to undo, when it is so already. */
  switchFile(file, off) {
    if (!!file.hidden === off) return false;
    this._remember([file]);
    file.hidden = off;
    return true;
  }

  /** Shows these again: not hidden, not left out, and among the isolated when Isolate is on. */
  reveal(list) {
    this._remember();
    this._unhide(list);
    for (const e of list) {
      this._off.delete(e);
      this._isolated?.add(e);
    }
  }

  /** Takes Hide off these. A Part hidden with its Element comes back alone: the Element's other Parts are then hidden themselves. */
  _unhide(list) {
    for (const e of list) if (!e.part) this._hidden.delete(e);
    for (const e of list) {
      if (e.part && this._hidden.delete(e.of)) for (const p of e.of.parts ?? []) this._hidden.add(p);
      this._hidden.delete(e);
    }
  }

  /**
   * Parts a Zone has just cut (made: those cut again too, which stay as they are). One of an Element in
   * an unticked legend row is left out as it was, if it is in that row too (coloured by Zone it may be in
   * another). Not a step to undo: the steps kept have it as well.
   */
  cut(made) {
    const sameRow = (p) => !p.colourEntries || !p.of.colourEntries || p.colourEntries.some((i) => p.of.colourEntries.includes(i));
    const list = made.filter((p) => !this._looks.has(p) && sameRow(p));
    for (const off of [this._off, ...this._undo.map((u) => u.off)]) for (const p of list) if (off.has(p.of)) off.add(p);
  }

  /** Whether it was in the scene at the last refresh(). */
  knows(e) { return this._looks.has(e); }

  /**
   * The rows of the colour legend some are in changed (coloured by Zone, the Zones cut elsewhere): what is
   * in another row now is left out when that row was unticked, all of it. rows: Element or Part -> the
   * rows' names it was in, of those in the scene before; now(x): those it is in; made: Parts
   * new to the scene: one in a row its Element was in is left out as that was. A row that went unticked
   * is so again when it is back (a Zone removed, and Undo). Not a step to undo: the steps kept have
   * it as well.
   */
  follow(rows, now, made) {
    const still = [...rows].filter(([x]) => !x.gone).map(([x, was]) => [x, was, now(x)]), changed = still.filter(([, was, is]) => !is.some((r) => was.includes(r)));
    const fresh = made.map((p) => [p, now(p), rows.get(p.of) ?? []]);
    const before = new Set([...rows].flatMap(([x, was]) => (x.absent ? [] : was))), after = new Set([...still, ...fresh.map(([p, is]) => [p, is, is])].flatMap(([, , is]) => is));
    for (const off of [this._off, ...this._undo.map((u) => u.off)]) {
      if (!off.size && !(off === this._off && this._rowsGone.size)) continue;
      const on = new Set(), out = new Set();   // rows with something not left out; with something left out
      for (const [x, was] of rows) if (!x.absent) for (const r of was) { if (off.has(x)) out.add(r); else if (!this._byHide(x)) on.add(r); }
      const live = off === this._off, untickedRow = (r) => (before.has(r) ? out.has(r) && !on.has(r) : live && this._rowsGone.has(r));
      const unticked = (is) => is.length > 0 && is.every(untickedRow);
      const set = [
        ...fresh.map(([p, is, host]) => [p, is.some((r) => host.includes(r)) ? off.has(p.of) : unticked(is)]),
        ...changed.map(([x, , is]) => [x, unticked(is)]),
      ];
      for (const [x, o] of set) if (o) off.add(x); else off.delete(x);
      if (live) for (const r of before) if (!after.has(r) && untickedRow(r)) this._rowsGone.add(r);
    }
    for (const r of after) this._rowsGone.delete(r);
  }

  /** Clears everything hidden by hand. False, and no step to undo, when there is nothing to clear. */
  showAll() {
    const { hidden, off, isolated } = this.snapshot();
    if (!hidden.length && !off.length && !isolated) return false;
    this._remember();
    this._hidden.clear();
    this._off.clear();
    this._rowsGone.clear();
    this._isolated = null;
    return true;
  }

  /**
   * Takes back the last step. False when there is none, or nothing to see: it was only about Parts that are
   * gone, or Files switched back since.
   */
  undo() {
    const last = this._undo.pop();
    if (!last) return false;
    const files = last.files.map(([f, off]) => [typeof f === 'string' ? this._findFile(f) : f, off]).filter(([f, off]) => f && !!f.hidden !== off);
    for (const [f, off] of files) f.hidden = off;
    const was = this.snapshot(), any = [this._hidden, this._off, this._isolated ?? []].some((set) => [...set].some((e) => this._isAway(e)));
    this._hidden = last.hidden;
    this._off = last.off;
    this._isolated = last.isolated;
    return files.length > 0 || !(any || last.files.length) || !sameView(was, this.snapshot());
  }

  /** The step to undo what comes next. files: the Files (and axes) it switches; the others are not the step's. */
  _remember(files = []) {
    this._undo.push({
      hidden: new Set(this._hidden), off: new Set(this._off), isolated: this._isolated && new Set(this._isolated),
      files: files.map((f) => [f, !!f.hidden]),
    });
    if (this._undo.length > UNDO_STEPS) this._undo.shift();
    this.onStep?.();
  }

  /**
   * Counts for the visibility bar. hidden: by Hide; off: in unticked legend rows; offOnly: of
   * those, the ones not also hidden by Hide; isolated: how many, or null when Isolate is off;
   * undo: steps to take back.
   */
  summary() {
    const { hidden, off, isolated } = this.snapshot();
    return {
      hidden: hidden.length, off: off.length, offOnly: off.filter((e) => !this._hidden.has(e)).length,
      isolated: isolated && isolated.length, undo: this._undo.length,
    };
  }

  // ---------- saved views ----------

  /**
   * What was hidden by hand, for a saved view: the Elements hidden by Hide, in unticked legend
   * rows, and isolated (null when Isolate is off), each in the order they were added.
   */
  snapshot() {
    const only = this._isolatedHere();
    return { hidden: this._here(this._hidden), off: this._here(this._off), isolated: only && this._here(only) };
  }

  /**
   * Shows what a saved view hid by hand: { hidden, off, isolated } as snapshot() gives them. files: the
   * Files (and axes) the view is about to switch, which are in the same step. One step to undo, only when something
   * changes. Returns whether it does.
   */
  restore({ hidden = [], off = [], isolated = null }, files = []) {
    const same = sameView(this.snapshot(), { hidden, off, isolated });
    if (same && !files.length) return false;
    this._remember(files);
    if (same) return true;
    this._hidden = new Set(hidden);
    this._off = new Set(off);
    this._isolated = isolated ? new Set(isolated) : null;
    return true;
  }

  /**
   * Elements taken out of the scene (a File removed, or replaced). The rest keep what was hidden by hand.
   * What was hidden on these, their Parts and Areas is kept by key, now and in the steps to undo, for when that File, or a
   * Version of it that has them, is back; so is their File in the steps. When only they were isolated, Isolate is off until then.
   */
  remove(gone) {
    const out = new Set(gone), files = new Set(gone.map((e) => e.model));
    const left = (x) => typeof x !== 'string' && out.has(x.of ?? x);
    this._changeSets((set) => new Set([...set].map((x) => (left(x) ? x.key : x))));
    for (const u of this._undo) u.files = u.files.map(([f, off]) => [files.has(f) || files.has(f.rec) ? f.key : f, off]);
    for (const e of gone) {
      if (this._focus?.has(e)) this._focus = null;
      this._looks.delete(e);
      this._highlighted.delete(e);
    }
  }

  /**
   * Parts no longer in the scene (partscene.js sets `gone`: their Zone was removed, or cuts
   * elsewhere now). What was hidden by hand on them and the steps to undo stay for when they
   * are back; those of an Element that is not in the scene any more are forgotten.
   */
  away(gone) {
    const there = new Set(this.elements);
    for (const e of gone) { this._looks.delete(e); this._highlighted.delete(e); }
    this.forget(gone.filter((e) => !there.has(e.of)));
  }

  /**
   * Areas taken away: forgotten here and in the steps to undo.
   * When only they were isolated, Isolate ends.
   */
  forget(gone) {
    if (!gone.length) return;
    const drop = (x) => {
      const only = x.isolated?.size > 0;
      for (const e of gone) { x.hidden.delete(e); x.off.delete(e); x.isolated?.delete(e); }
      return only && !x.isolated.size ? null : x.isolated;
    };
    this._isolated = drop({ hidden: this._hidden, off: this._off, isolated: this._isolated });
    for (const u of this._undo) u.isolated = drop(u);
    for (const e of gone) { this._looks.delete(e); this._highlighted.delete(e); }
  }

  /**
   * Elements that come into the scene Hidden, as by Hide (a Drawing's Layers that are off): the steps to undo there
   * are, all made before, have them hidden too.
   */
  startHidden(list) {
    for (const set of [this._hidden, ...this._undo.map((u) => u.hidden)]) for (const e of list) set.add(e);
  }

  /**
   * Elements come into the scene with what was hidden by hand on them (a File put back, or
   * replaced by a newer version): { hidden, off, isolated } as Elements. Isolated ones join
   * Isolate, or start it when it is off; none: Isolate stays as it is. No step to undo.
   */
  admit({ hidden = [], off = [], isolated = [] }) {
    this._backAgain();
    for (const e of hidden) this._hidden.add(e);
    for (const e of off) this._off.add(e);
    if (isolated.length) {
      this._isolated ??= new Set();
      for (const e of isolated) this._isolated.add(e);
    }
  }
}
