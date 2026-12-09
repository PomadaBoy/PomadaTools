// The Look of every Element (see CONTEXT.md): Hidden, Ghost or shown. The Look order decides
// when several things apply. Hidden wins: by Hide, by Hide matching, or because the Element's
// File is switched off. Left out comes next: outside the filter's Isolate, isolated away, or in
// an unticked colour legend row. A Left out Element is Hidden, or a Ghost when the Ghost cube is
// on. Last, an Element with no value for the colour is drawn grey, or a Ghost with the cube on.
//
// The Look keeps what was hidden by hand (Hide, Isolate, unticked legend rows) and the steps to
// undo it. Other parts of the viewer tell it what they decide: the filter (which Elements match,
// on e.match, and whether it isolates or hides them), whether each File is switched off (on
// e.model.hidden), and which Elements have no value for the colour.

const UNDO_STEPS = 50;

export class Look {
  /**
   * elements: the scene's Elements, in order. This is the viewer's own list; the Look reads it
   * and never changes it. Each one has { i, model: { hidden }, match, shown, ghost }.
   * noColour(e): true when colour by parameter is on and e has no value for it.
   */
  constructor(elements, { ghostCube = false, noColour = () => false } = {}) {
    this.elements = elements;
    this._ghostCube = !!ghostCube;
    this._noColour = noColour;
    this._filter = { active: false, mode: 'isolate' };
    this._hidden = new Set();      // hidden by hand
    this._off = new Set();         // unticked in the colour legend
    this._isolated = null;         // when set, only these can show
    this._undo = [];
  }

  // ---------- what the rest of the viewer decides ----------

  get ghostCube() { return this._ghostCube; }
  setGhostCube(on) { this._ghostCube = !!on; }

  /** The filter: whether it is on, and whether it isolates the matching Elements or hides them. */
  setFilter({ active, mode }) {
    this._filter = { active: !!active, mode: mode === 'hide' ? 'hide' : 'isolate' };
  }

  // ---------- the Look of every Element ----------

  /**
   * Decides every Element's Look and writes it on the Element (e.shown, e.ghost). Returns the
   * Elements that became a Ghost or stopped being one: they need repainting.
   */
  refresh() {
    const changed = [];
    for (const e of this.elements) {
      let shown = true, ghost = false;
      if (this._hiddenOnPurpose(e)) shown = false;
      else if (this._leftOut(e)) {
        if (this._ghostCube) ghost = true; else shown = false;
      } else if (this._ghostCube && this._noColour(e)) ghost = true;
      if (ghost !== e.ghost) changed.push(e);
      e.shown = shown;
      e.ghost = ghost;
    }
    return changed;
  }

  _hiddenOnPurpose(e) {
    const f = this._filter;
    return !!e.model?.hidden || this._hidden.has(e) || (f.active && f.mode === 'hide' && e.match);
  }

  _leftOut(e) {
    const f = this._filter;
    return (f.active && f.mode === 'isolate' && !e.match) || this._isolatedAway(e) || this._off.has(e);
  }

  _isolatedAway(e) { return this._isolated != null && !this._isolated.has(e); }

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

  /** What was hidden by hand, as a saved view keeps it: Element indexes, in the order they were added. */
  snapshot() {
    const ids = (set) => [...set].map((e) => e.i);
    return { hidden: ids(this._hidden), off: ids(this._off), isolated: this._isolated ? ids(this._isolated) : null };
  }

  /**
   * Shows what a saved view hid by hand. Indexes outside the scene are dropped. A view without any
   * of hidden, off or isolated changes nothing. One step to undo, only when something changes.
   * Returns whether it changed.
   */
  restore(s) {
    if (!s || !(s.hidden || s.off || 'isolated' in s)) return false;
    const pick = (list) => new Set((Array.isArray(list) ? list : [])
      .filter((i) => Number.isInteger(i) && i >= 0 && i < this.elements.length)
      .map((i) => this.elements[i]));
    const next = { hidden: pick(s.hidden), off: pick(s.off), isolated: Array.isArray(s.isolated) ? pick(s.isolated) : null };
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
    const wasIsolated = this._isolated?.size > 0;
    for (const e of gone) {
      this._hidden.delete(e);
      this._off.delete(e);
      this._isolated?.delete(e);
    }
    if (wasIsolated && !this._isolated.size) this._isolated = null;
    this._undo.length = 0;
  }
}
