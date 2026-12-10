// The Selection (CONTEXT.md): the Elements selected, one or several. A click selects one;
// Ctrl+click (Cmd on a Mac) adds an Element or, when it is selected already, takes it out;
// Shift+click takes one out, as in Revit. The current one is the one picked last, or the one
// chosen in the inspect panel's list: the panel shows its properties and the Hide / Isolate /
// Cut bar stands where it was clicked.

/** What a click does with the modifier keys held: 'only' (none), 'toggle' (Ctrl or Cmd), 'remove' (Shift). */
export const clickHow = (ev) => (ev?.shiftKey ? 'remove' : ev?.ctrlKey || ev?.metaKey ? 'toggle' : 'only');

export class Selection {
  #at = new Map();      // Element -> where it was clicked (what click() was given), in the order picked
  #current = null;

  /** How many are selected. */
  get size() { return this.#at.size; }
  /** The selected Elements, in the order they were picked. */
  get all() { return [...this.#at.keys()]; }
  /** The one picked last (or chosen with focus), or null. */
  get current() { return this.#current; }
  has(e) { return this.#at.has(e); }
  /** Where e was clicked when it was picked, or null (picked from a list, or by a View). */
  at(e) { return this.#at.get(e) ?? null; }

  /**
   * A click on Element e, or on nothing (e null). how: 'only' selects e alone (nothing: clears),
   * 'toggle' adds e or takes it out, 'remove' takes e out; with nothing clicked these keep the
   * Selection. at: where e was clicked. True when the Selection or its current one changed;
   * clicking the one selected Element again only moves where it was clicked.
   */
  click(e, how = 'only', at = null) {
    if (how === 'only') {
      if (!e) return this.clear();
      if (this.#at.size === 1 && this.#current === e) {
        if (at) this.#at.set(e, at);
        return false;
      }
      this.#at.clear();
      this.#add(e, at);
      return true;
    }
    if (!e) return false;
    if (this.#at.has(e)) return this.drop(e);
    if (how === 'remove') return false;
    this.#add(e, at);
    return true;
  }

  /** Makes a selected Element the current one (the inspect panel's list); the order stays. True when it changed. */
  focus(e) {
    if (!this.#at.has(e) || this.#current === e) return false;
    this.#current = e;
    return true;
  }

  /** Takes e out; when it was the current one, the one picked last of the rest is. True when it was selected. */
  drop(e) {
    if (!this.#at.delete(e)) return false;
    if (this.#current === e) this.#current = this.#last();
    return true;
  }

  /** Exactly these Elements, picked in this order (a View): the last is current. True when it changed. */
  set(list) {
    const next = [...new Set(list.filter(Boolean))];
    const now = this.all;
    if (next.length === now.length && next.every((e, i) => e === now[i])) return false;
    this.#at.clear();
    this.#current = null;
    for (const e of next) this.#add(e, null);
    return true;
  }

  /** Keeps only those passing test (what is still shown). True when any went. */
  keep(test) {
    let gone = false;
    for (const e of [...this.#at.keys()]) if (!test(e)) { this.#at.delete(e); gone = true; }
    if (gone && !this.#at.has(this.#current)) this.#current = this.#last();
    return gone;
  }

  /** Nothing selected. True when something was. */
  clear() {
    if (!this.#at.size) return false;
    this.#at.clear();
    this.#current = null;
    return true;
  }

  #add(e, at) {
    this.#at.set(e, at);
    this.#current = e;
  }

  #last() {
    let last = null;
    for (const e of this.#at.keys()) last = e;
    return last;
  }
}
