// Click modes (see CONTEXT.md): what a click on the model does. Exactly one is on: Select, the
// default, or a mode a tool started (Measure, Click faces, Pick points to place a File, and for
// Zones: the points to split along, a sketch drawn, a box edited). Starting one ends
// the one that was on; the pointer and Escape go to the one that is on; when a mode ends,
// Select is on again. Dragging a cut arrow is not a mode: it works in every one.
//
// A mode is { name, start?(...args), end?(), mayEnd?(), click?(ev), dblclick?(ev), hover?(ev, onHandle),
// leave?(), key?(ev), escape?() }. start and end set up and clear what the mode shows (its notes,
// the preview line). mayEnd: false when the reader keeps it on, asked before another mode takes its
// place, or its card is closed by hand (a drawing, or what was changed in Edit box or Edit sketch, that would
// be lost). key: a key pressed outside a field, true when the mode took it.

export class ClickModes {
  /** select: the default mode, on at first and whenever another ends. */
  constructor(select) {
    this.select = select;
    this.current = select;
  }

  /** The mode that is on. */
  get on() { return this.current; }

  /** Whether `mode` is on. */
  is(mode) { return this.current === mode; }

  /**
   * Makes room for `mode` (null: for whatever else would end the one that is on): the one that is
   * on ends, unless it may not (mayEnd). Whether there is room.
   */
  makeRoom(mode = null) {
    if (this.current === mode) return true;
    if (this.current.mayEnd?.() === false) return false;
    this.end(this.current);
    return true;
  }

  /** Turns `mode` on (args: for its start); the one that was on ends first. On already: nothing. False when that one stays on. */
  start(mode, ...args) {
    if (this.current === mode) return true;
    if (!this.makeRoom(mode)) return false;
    this.current = mode;
    mode.start?.(...args);
    return true;
  }

  /**
   * Ends `mode` when it is on (Select never ends): Select is on again. True when it ended. The
   * mode is off before its end() runs, so ending it again from there does nothing.
   */
  end(mode) {
    if (mode !== this.current || mode === this.select) return false;
    this.current = this.select;
    mode.end?.();
    return true;
  }

  /** A click on the model (not a drag). */
  click(ev) { this.current.click?.(ev); }

  /** A double click on the model: true when the mode that is on took it (otherwise the view fits the model). */
  dblclick(ev) {
    if (!this.current.dblclick) return false;
    this.current.dblclick(ev);
    return true;
  }

  /** A key pressed outside a field: true when the mode that is on took it. */
  key(ev) { return !!this.current.key?.(ev); }

  /** The pointer over the model, not pressed; onHandle: over a cut arrow. */
  hover(ev, onHandle) { this.current.hover?.(ev, onHandle); }

  /** The pointer left the model. */
  leave() { this.current.leave?.(); }

  /** An Escape that closed nothing else first (the Import preview, the colour picker, a menu, Settings, a Zone's Values, a Clash looked at): the mode that is on takes it. */
  escape() { this.current.escape?.(); }
}
