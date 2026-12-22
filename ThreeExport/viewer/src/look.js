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
// e.model.hidden), colour by parameter (each mesh's colour, and which Elements have no value for
// it), and what is Highlighted. The Look draws the result through its draw adapter (batches.js).
//
// Parts (CONTEXT.md, Part) have a Look of their own, as in Revit: setParts() gives them, and the
// Look takes each one as it takes an Element. Parts visibility decides which of a cut Element
// and its Parts are in the scene at all: the one that is not has `absent` set, and is Hidden.

const UNDO_STEPS = 50;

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
   */
  constructor(elements, {
    draw = () => {}, onDraw = () => {}, colourOf = () => null, alphaOf = () => 1, noColour = () => false, ghostCube = false,
  } = {}) {
    this.elements = elements;
    this._draw = draw;
    this._onDraw = onDraw;
    this._colourOf = colourOf;
    this._alphaOf = alphaOf;
    this._noColour = noColour;
    this._ghostCube = !!ghostCube;
    this._filter = { active: false, mode: 'isolate' };
    this._highlighted = new Set();
    this._hidden = new Set();      // hidden by hand
    this._off = new Set();         // unticked in the colour legend
    this._isolated = null;         // when set, only these can show
    this._focus = null;            // the Clash looked at: Element -> { colour, alpha }
    this._undo = [];
    this.onStep = null;            // called for each step to undo (the viewer's one Undo history)
    this._looks = new Map();       // Element -> 'hidden' | 'ghost' | 'shown', from the last refresh()
    this._drawn = { visible: true, ghost: false, colour: null, alpha: 1, highlighted: false };
    this.parts = [];
  }

  /** The Parts (partscene.js) and Areas (areascene.js) in the scene, each with a Look of its own. Call refresh() afterwards. */
  setParts(list) { this.parts = list; }

  /** The Elements, then the Parts and Areas. */
  *_all() {
    yield* this.elements;
    yield* this.parts;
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
    for (const e of this._all()) {
      this._looks.set(e, this._decide(e));
      this._drawElement(e);
    }
    this._onDraw();
  }

  /** Decides and draws these again, and nothing else: Areas just marked or drawn anew. */
  refreshThese(list) {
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
    for (const m of e.meshes) {
      d.colour = d.ghost ? null : clash ? clash.colour : this._colourOf(e, m);
      d.alpha = d.ghost ? 1 : clash ? clash.alpha : this._alphaOf(e, m);
      this._draw(m, d);
    }
    if (e.lines) {
      for (const m of e.lines) {
        d.colour = d.ghost ? null : this._colourOf(e, m);
        d.alpha = d.ghost ? 1 : this._alphaOf(e, m);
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
    return this._hidden.has(e) || (f.active && f.mode === 'hide' && !!e.match);
  }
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
  _isolatedAway(e) {
    const only = this._isolated;
    return only != null && !only.has(e) && !((e.part || e.area) && (only.has(e.of) || only.has(e.on)));
  }

  /** Hidden by hand: by Hide, isolated away, or in an unticked colour legend row. */
  handHidden(e) { return this._hidden.has(e) || this._off.has(e) || this._isolatedAway(e); }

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

  /** Only these can show; any of them hidden by Hide show again. */
  isolate(list) {
    this._remember();
    this._isolated = new Set(list);
    for (const e of list) this._hidden.delete(e);
  }

  /** Shows these again: not hidden, not left out, and among the isolated when Isolate is on. */
  reveal(list) {
    this._remember();
    for (const e of list) {
      this._hidden.delete(e);
      this._off.delete(e);
      this._isolated?.add(e);
    }
  }

  /** Clears everything hidden by hand. False, and no step to undo, when there is nothing to clear. */
  showAll() {
    if (!this._hidden.size && !this._off.size && !this._isolated) return false;
    this._remember();
    this._hidden.clear();
    this._off.clear();
    this._isolated = null;
    return true;
  }

  /** Takes back the last step. False when there is none. */
  undo() {
    const last = this._undo.pop();
    if (!last) return false;
    this._hidden = last.hidden;
    this._off = last.off;
    this._isolated = last.isolated;
    return true;
  }

  _remember() {
    this._undo.push({ hidden: new Set(this._hidden), off: new Set(this._off), isolated: this._isolated && new Set(this._isolated) });
    if (this._undo.length > UNDO_STEPS) this._undo.shift();
    this.onStep?.();
  }

  /**
   * Counts for the visibility bar. hidden: by Hide; off: in unticked legend rows; offOnly: of
   * those, the ones not also hidden by Hide; isolated: how many, or null when Isolate is off;
   * undo: steps to take back.
   */
  summary() {
    let offOnly = 0;
    for (const e of this._off) if (!this._hidden.has(e)) offOnly++;
    return {
      hidden: this._hidden.size, off: this._off.size, offOnly,
      isolated: this._isolated ? this._isolated.size : null, undo: this._undo.length,
    };
  }

  // ---------- saved views ----------

  /**
   * What was hidden by hand, for a saved view: the Elements hidden by Hide, in unticked legend
   * rows, and isolated (null when Isolate is off), each in the order they were added.
   */
  snapshot() {
    return { hidden: [...this._hidden], off: [...this._off], isolated: this._isolated ? [...this._isolated] : null };
  }

  /**
   * Shows what a saved view hid by hand: { hidden, off, isolated } as snapshot() gives them.
   * One step to undo, only when something changes. Returns whether it changed.
   */
  restore({ hidden = [], off = [], isolated = null }) {
    const next = { hidden: new Set(hidden), off: new Set(off), isolated: isolated ? new Set(isolated) : null };
    const same = (x, y) => x === y || (!!x && !!y && x.size === y.size && [...x].every((e) => y.has(e)));
    if (same(this._hidden, next.hidden) && same(this._off, next.off) && same(this._isolated, next.isolated)) return false;
    this._remember();
    this._hidden = next.hidden;
    this._off = next.off;
    this._isolated = next.isolated;
    return true;
  }

  /**
   * Elements taken out of the scene (a File removed). The rest keep what was hidden by hand.
   * When only removed Elements were isolated, Isolate ends. The steps to undo are dropped.
   */
  remove(gone) {
    for (const e of gone) if (this._focus?.has(e)) this._focus = null;
    const wasIsolated = this._isolated?.size > 0;
    for (const e of gone) {
      this._looks.delete(e);
      this._highlighted.delete(e);
      this._hidden.delete(e);
      this._off.delete(e);
      this._isolated?.delete(e);
    }
    if (wasIsolated && !this._isolated.size) this._isolated = null;
    this._undo.length = 0;
  }

  /**
   * Areas taken away: forgotten here and in the steps to undo, which stay (remove drops them).
   * When only they were isolated, Isolate ends.
   */
  forget(gone) {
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
   * Elements come into the scene with what was hidden by hand on them (a File put back, or
   * replaced by a newer version): { hidden, off, isolated } as Elements. Isolated ones join
   * Isolate, or start it when it is off; none: Isolate stays as it is. Like remove, no step to
   * undo: the steps to undo are dropped.
   */
  admit({ hidden = [], off = [], isolated = [] }) {
    for (const e of hidden) this._hidden.add(e);
    for (const e of off) this._off.add(e);
    if (isolated.length) {
      this._isolated ??= new Set();
      for (const e of isolated) this._isolated.add(e);
    }
    this._undo.length = 0;
  }
}
