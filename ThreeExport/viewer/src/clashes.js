// Clash checks (CONTEXT.md: Clash check, Clash): which Elements are checked against which, what
// counts, and what the last run found. The measuring is clash.js, run over a whole check by
// clashrun.js; the card is clashpanel.js.
//
// A check: { id, name ('' : made from its sides), a, b: its Sides, kind, limit (metres), usual,
//   skip: [[category, category], ...], out, run: null or { at (ISO time), files, asked }, items, aside }
//   usual  leaves out what always is in each other: bars (always in concrete: they are checked
//          against bars only), insulation on its pipe, a Revit Part in the Element it was made
//          from (an export of a view that shows both)
//   skip   left out by hand: pairs of categories, not checked against each other
//   out    left out by hand, against everything: [{ type: a type's name, in any category } or
//          { key, category, name }: that Element, ...]
//   aside  Clashes found before of what is left out by hand since: not listed, not counted, and
//          back in items with their status and note once it is not left out any more (sift())
//   run    files: what each File in the scene was then (seen()), so a run that is out of date is
//          said; names: what those it looks at were called, for one no longer there;
//          asked: what was asked then, so a check changed since is known
// A Side: { file: a File's entry, or null for all; link: a linked model in that File ('' for the
//   File without its links), or undefined for both; categories: [those taken], or null for all;
//   keys: [Element keys], of Elements selected or isolated by hand, or null; filter: a saved
//   filter (viewstate.js), or null, and in it files: the Files it leaves out, by entry (a newer
//   version has another name); without: { keys, files }: hidden by hand and switched off when the
//   Side was taken from what is shown, or undefined }
// A Clash: { a, b: Element keys, value (metres, or null), at, from?, to?, through?, crosses?, status, note, since,
//   names: { a, b: { category, name, type? (when it is another than the name) } }, as they were, for when an Element is gone }
//   status  'new' found for the first time (or again, after it was resolved), 'active' found
//           before, 'accepted' it may stay, 'resolved' no longer found
//   was     its status before the check asked something else and no longer found it: it has that
//           again when it is found again (the limit put up, and down again)
// Every change that can be undone gives a step { text, undo }. A run is no step: what it measured
// stays, and the undo of a change made before it changes what the run left of that change.
// Pure: testable in Node.
import { KINDS } from './clash.js';
import { fileOfKey } from './keys.js';

export const VERSION = 1;
export const STATUSES = ['new', 'active', 'accepted', 'resolved'];
export const STATUS_LABELS = { new: 'New', active: 'Active', accepted: 'Accepted', resolved: 'Resolved' };
/**
 * What a check can ask (clash.js KINDS measures it): label, ask and note: in words, on the card;
 * limit: what a new check starts with, metres; is: said after the length; most: the worst is the
 * longest, not the shortest.
 */
export const KIND = {
  overlap: {
    label: 'Overlap', ask: 'Overlap deeper than', limit: 0.01, is: 'deep', most: true,
    note: 'How far one goes into the other. What only touches is no clash; what goes right through something thinner always is.',
  },
  distance: {
    label: 'Distance', ask: 'Nearer to each other than', limit: 0.05, is: 'apart',
    note: 'The shortest way between them. What touches or overlaps is found too; each can be left off the list.',
  },
  height: {
    label: 'Free height', ask: 'Free height less than', limit: 4.5, is: 'high',
    note: 'Straight up from one to the other, where they are over each other: a bridge over a road or the terrain.',
  },
};
/** The most Clashes a check keeps: more is a check to be asked differently. */
export const MOST = 20000;

export const newSide = (more = {}) => ({ file: null, link: undefined, categories: null, keys: null, filter: null, ...more });
/** What a check asks before anything is chosen. */
export const newAsk = (more = {}) => ({ name: '', a: newSide(), b: newSide(), kind: 'overlap', limit: KIND.overlap.limit, usual: true, skip: [], out: [], ...more });

/** How the two of a Clash of a 'distance' check are to each other. */
export const NEARNESS = { overlap: 'Overlap', touch: 'Touch', gap: 'Gap' };
/** Two nearer than this touch, metres: what would read as 0 mm. Two faces on each other are a hair apart, or in each other, by rounding. */
const TOUCH = 0.0005;
export const nearness = (x) => (x.crosses || x.value < 0 ? 'overlap' : x.value < TOUCH ? 'touch' : 'gap');

// ---------- what is in no check, and what is left out in one ----------
/** Categories that are no bodies: spaces, openings, grids. Never on a Side, unless selected. */
const NO_BODY = /^(ifc(space|spatialzone|zone|opening|virtual|grid|annotation|alignment).*|rooms|spaces|areas|grids|levels|lines|mass|zones)$/i;
export const hasBody = (category) => !NO_BODY.test(String(category ?? '').trim());
const BAR = /(rebar|reinforc|reinforcing|tendon)/i, INSULATION = /(insulation|lining)/i, PIPE = /(pipe|duct|flowsegment|flowfitting|distribution)/i;
/** Whether two categories are in each other as they should be: a bar and anything but a bar, insulation and a pipe. */
export function usual(a, b) {
  const x = String(a ?? ''), y = String(b ?? '');
  if (BAR.test(x) !== BAR.test(y)) return true;
  return (INSULATION.test(x) && PIPE.test(y) && !INSULATION.test(y)) || (INSULATION.test(y) && PIPE.test(x) && !INSULATION.test(x));
}
/** Whether Element p is a Revit Part made from Element e, as far as its parameters say: of that category, family and type, in the same model. */
export function madeFrom(p, e) {
  const from = p.d.params;
  return !!from?.['Original Category'] && from['Original Category'] === e.d.category && p.model === e.model && (p.d.link ?? '') === (e.d.link ?? '')
    && [['Original Family', 'family'], ['Original Type', 'type']].every(([name, k]) => !from[name] || !e.d[k] || from[name] === e.d[k]);
}
/** What a Clash's Element was of: its type's name. */
export const typeOf = (name) => name.type ?? name.name;
const sameOut = (p, q) => (p.type !== undefined ? p.type === q.type : p.key === q.key);
/** A test for an Element: whether a check leaves it out by hand (its `out`), by its type or itself. */
export function leavesOut(out) {
  const types = new Set(out.map((o) => o.type)), keys = new Set(out.map((o) => o.key));
  return (e) => keys.has(e.key) || (!!e.d.type && types.has(e.d.type));
}
const pairOf = (a, b) => (String(a) <= String(b) ? [a, b] : [b, a]).join('\n');
/** Which Clash it is, whichever run found it: its two Elements. */
const pairKey = (x) => pairOf(x.a, x.b);

/**
 * The Elements ({ key, d, model: { key } }) on a Side. passes(filter): a test for one, of a saved
 * filter; it is asked for once.
 */
export function onSide(side, elements, passes = null) {
  const keys = side.keys && new Set(side.keys), off = side.without && new Set(side.without.keys), categories = side.categories && new Set(side.categories), test = side.filter && passes ? passes(side.filter) : null;
  return elements.filter((e) => {
    if (keys) return keys.has(e.key);
    if (side.file && e.model.key !== side.file) return false;
    if (off && (off.has(e.key) || side.without.files.includes(e.model.key))) return false;
    if (side.link !== undefined && (e.d.link ?? '') !== side.link) return false;
    if (categories ? !categories.has(String(e.d.category)) : !hasBody(e.d.category)) return false;
    return !test || test(e);
  });
}

/** What a Side is, in a word or two: for a check's name. files: entry -> name. */
export function sideText(side, files = new Map()) {
  if (side.keys) return `${side.keys.length} element${side.keys.length === 1 ? '' : 's'}`;
  const short = (n) => String(n).replace(/\.(ifc|rvt|glb|html?|dwg|dxf)$/i, '');
  const file = side.file ?? (files.size === 1 ? [...files.keys()][0] : null);   // (all files, when there is one)
  const where = side.link ? short(side.link) : file ? short(files.get(file) ?? file) : '';
  const what = side.categories?.length ? (side.categories.length <= 2 ? side.categories.join(', ') : `${side.categories.length} categories`) : '';
  return [where, what, side.filter ? 'filter' : side.without ? 'shown' : ''].filter(Boolean).join(': ') || 'Everything';
}
export function checkName(c, files = new Map()) {
  if (c.name) return c.name;
  const called = new Map([...Object.entries(c.run?.names ?? {}), ...files]), [a, b] = [sideText(c.a, called), sideText(c.b, called)];
  return a === b ? `${a}, in itself` : `${a} × ${b}`;
}

/** What a check asks for, as text: another text, another question. */
const askedFor = (c) => JSON.stringify([c.a, c.b, c.kind, c.limit, c.usual, c.skip, ...(c.out.length ? [c.out] : [])]);
/** What a File is now, as far as its Clashes go: where it is and what is in it. rec: { root: { matrixWorld }, count }; content: its Elements' places and shapes in a word (clashpanel.js). */
export const seen = (rec, content = '') => `${rec.count}@${[...rec.root.matrixWorld.elements].map((v) => Math.round(v * 1e4) / 1e4).join(',')}${content && `#${content}`}`;
/** Whether a File is as it was. A check saved before the content was kept tells its number of Elements and its place only. */
function sameFile(was, now) {
  const [p, q] = [was, now].map((t) => String(t).split('#'));
  return p[0] === q[0] && (p[1] === undefined || q[1] === undefined || p[1] === q[1]);
}
/** The Files (entries) a check looks at, a Set; null for all there are. */
function filesOf(c) {
  const on = new Set();
  for (const s of [c.a, c.b]) {
    if (s.keys) for (const k of s.keys) on.add(fileOfKey(k)); else if (s.file) on.add(s.file); else return null;
  }
  return on;
}

export class Clashes {
  constructor(saved = null) {
    this.list = [];
    this._next = 1;
    if (saved && saved.version === VERSION && Array.isArray(saved.checks)) {
      for (const c of saved.checks) { const x = readCheck(c); if (x && !this.get(x.id)) this.list.push(x); }
    }
    for (const c of this.list) this._next = Math.max(this._next, Number(/^c(\d+)$/.exec(c.id)?.[1] ?? 0) + 1);
    this.current = this.list.find((c) => c.id === saved?.current)?.id ?? this.list[0]?.id ?? null;
  }

  get(id) { return this.list.find((c) => c.id === id); }
  get shown() { return this.get(this.current) ?? null; }

  /** A new check, with these: { name, a, b, kind, limit, usual, skip, out }. */
  add(spec) {
    const c = { id: `c${this._next++}`, ...newAsk(clean(spec)), run: null, items: [], aside: [] };
    this.list.push(c);
    const before = this.current;
    this.current = c.id;
    return { check: c, step: { text: 'Check added', undo: () => { this._out(c); this.current = before; } } };
  }

  /** What a check asks, changed; what it found stays until it is run again, but for Clashes of what is left out by hand now. */
  edit(id, spec) {
    const c = this.get(id), next = clean(spec), was = {};
    for (const k of Object.keys(next)) was[k] = c[k];
    if (Object.keys(next).every((k) => JSON.stringify(was[k]) === JSON.stringify(next[k]))) return {};
    const put = (spec) => { Object.assign(c, spec); sift(c); };
    put(next);
    return { step: { text: 'Check changed', undo: () => put(was) } };
  }

  remove(id) {
    const at = this.list.findIndex((c) => c.id === id), [c] = this.list.splice(at, 1), before = this.current;
    if (before === id) this.current = (this.list[at] ?? this.list[at - 1])?.id ?? null;
    return { step: { text: 'Check deleted', undo: () => { this.list.splice(at, 0, c); this.current = before; } } };
  }
  _out(c) { const at = this.list.indexOf(c); if (at >= 0) this.list.splice(at, 1); }

  /** The saved filters its checks' Sides have, each given to change(filter), true when it changed it (a name in it is another now): no other question. Whether any was. */
  eachFilter(change) {
    let any = false;
    for (const c of this.list) {
      const same = !!c.run && !this.changed(c);
      for (const s of [c.a, c.b]) if (s.filter && change(s.filter)) any = true;
      if (same) c.run.asked = askedFor(c);
    }
    return any;
  }

  /** Whether the check asks something else than its last run did. */
  changed(c) { return !!c.run && c.run.asked !== askedFor(c); }
  /**
   * What is not as it was in its last run, of the Files it looks at; files: those in the scene now
   * (entry -> seen()). Entries: { changed: moved or replaced, added: not there then, gone: not there now }.
   */
  since(c, files) {
    if (!c.run) return { changed: [], added: [], gone: [] };
    const then = c.run.files, on = filesOf(c), here = [...files.keys()].filter((k) => !on || on.has(k));
    return {
      changed: here.filter((k) => k in then && !sameFile(then[k], files.get(k))),
      added: here.filter((k) => !(k in then)),
      gone: [...on ?? Object.keys(then)].filter((k) => !files.has(k)),
    };
  }

  /** A test for two Elements: whether that pair is left out, by the usual ones or by hand. */
  skips(c) {
    const pairs = new Set(c.skip.map(([a, b]) => pairOf(a, b))), told = new Map();
    return (a, b) => {
      const key = pairOf(a.d.category, b.d.category);
      let out = told.get(key);
      if (out === undefined) { out = pairs.has(key) || (c.usual && usual(a.d.category, b.d.category)); told.set(key, out); }
      return out || (c.usual && (madeFrom(a, b) || madeFrom(b, a)));
    };
  }

  /**
   * Left out of a check from now on: { pair: [category, category] }, against each other, or
   * { type } or { key, category, name }, against everything. Their Clashes are set aside.
   */
  leaveOut(id, what) {
    const c = this.get(id), had = c.items.length, run = c.run, asked = askedFor(c), { pair } = what;
    if (pair) c.skip = [...c.skip, pair]; else {
      if (c.out.some((o) => sameOut(o, what))) return { n: 0 };
      c.out = [...c.out, readOut(what)];
    }
    const [own] = (pair ? c.skip : c.out).slice(-1);
    sift(c);
    // (no other question: what is left is what the run would have found)
    if (run?.asked === asked) c.run = { ...run, asked: askedFor(c) };
    const n = had - c.items.length, after = c.run;
    const undo = () => {
      if (pair) c.skip = c.skip.filter((p) => p !== own); else c.out = c.out.filter((o) => o !== own);
      sift(c);
      // (run since, without them: the check asks more than that run did)
      if (c.run === after) c.run = run;
    };
    return { n, step: { text: `${pair ? pair.join(' × ') : what.type ?? what.name} left out, ${n} clash${n === 1 ? '' : 'es'}`, undo } };
  }

  /**
   * What a run found put to what was known: found: [{ a, b, value, at, from?, to?, names }];
   * files: entry -> seen() of those in the scene; called: entry -> name. A Clash found again keeps its status and
   * note (a new one is active from then on); one no longer found is resolved, or goes when the
   * check asked something else before (it may be there still). Those set aside stay as they are.
   * Returns { found, fresh, back, resolved, more: not kept, past MOST }.
   */
  take(id, found, { at, files, called = new Map() }) {
    const c = this.get(id), changed = this.changed(c), aside = new Set(c.aside), known = new Map([...c.items, ...c.aside].map((x) => [pairKey(x), x]));
    const r = { found: found.length, fresh: 0, back: 0, resolved: 0, more: 0 };
    let list = found;
    if (list.length > MOST) { r.more = list.length - MOST; list = [...list].sort(worse(c.kind)).slice(0, MOST); }
    const items = [];
    c.aside = [];
    for (const f of list) {
      const key = pairKey(f), was = known.get(key);
      known.delete(key);
      const x = { ...f, status: 'new', note: '', since: at };
      if (was) {
        x.note = was.note;
        x.since = was.since;
        const before = was.status === 'resolved' ? was.was : was.status;
        if (before) x.status = before === 'new' ? 'active' : before; else { r.back++; x.since = at; }
      } else r.fresh++;
      items.push(x);
    }
    for (const was of known.values()) {
      if (aside.has(was)) { c.aside.push(was); continue; }
      // a File taken out: not looked at, so nothing is known
      const looked = [was.a, was.b].every((k) => files.has(fileOfKey(k)));
      if (!looked || was.status === 'resolved') { items.push(was); continue; }
      if (changed && was.status !== 'accepted' && !was.note) continue;
      r.resolved++;
      items.push({ ...was, status: 'resolved', ...(changed ? { was: was.status } : {}) });
    }
    items.sort(worse(c.kind));
    c.items = items;
    const on = filesOf(c);
    c.run = { at, files: Object.fromEntries(files), names: Object.fromEntries([...called].filter(([k]) => !on || on.has(k))), asked: askedFor(c) };
    return r;
  }

  /** A status, or a note, for these Clashes of a check. */
  set(id, list, { status, note }) {
    const c = this.get(id), run = c.run, before = new Map(list.map((x) => [pairKey(x), { status: x.status, note: x.note, was: x.was }]));
    if (list.every((x) => (status === undefined || x.status === status) && (note === undefined || x.note === note))) return {};
    for (const x of list) {
      if (status !== undefined) { x.status = status; delete x.was; }
      if (note !== undefined) x.note = note;
    }
    const undo = () => {
      for (const x of [...c.items, ...c.aside]) {
        const b = before.get(pairKey(x));
        if (!b) continue;
        if (note !== undefined && x.note === note) x.note = b.note;
        if (status === undefined) continue;
        if (c.run === run) { x.status = b.status; if (b.was) x.was = b.was; } else if (x.status === status) {
          // run since, and found: as that run would have said it
          x.status = { new: 'active', resolved: 'new' }[b.status] ?? b.status;
        } else if (x.was === status) x.was = b.status;
      }
    };
    const what = status !== undefined ? STATUS_LABELS[status] : note ? 'Note' : 'Note cleared';
    return { step: { text: list.length === 1 ? what : `${what}: ${list.length} clashes`, undo } };
  }

  /** How many of each status. */
  counts(c) {
    const n = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    for (const x of c.items) n[x.status]++;
    return n;
  }

  /**
   * The Files' entries (m1, m2 ...) the checks name, in the scene or not: in a saved page one taken out
   * before is free, and a File added there must not take its place in the checks.
   */
  files() {
    const out = new Set(), key = (k) => { const f = fileOfKey(k); if (f) out.add(f); };
    for (const c of this.list) {
      for (const s of [c.a, c.b]) {
        for (const f of [s.file, ...(s.filter?.files ?? []), ...(s.without?.files ?? [])]) if (f) out.add(f);
        for (const k of [...(s.keys ?? []), ...(s.without?.keys ?? [])]) key(k);
      }
      for (const f of Object.keys(c.run?.files ?? {})) out.add(f);
      for (const o of c.out) key(o.key);
      for (const x of [...c.items, ...c.aside]) { key(x.a); key(x.b); }
    }
    return out;
  }

  /** The checks as a page keeps them, or null when there are none. An Element is written once, however many Clashes it has. */
  save() {
    if (!this.list.length) return null;
    return {
      version: VERSION, current: this.current,
      checks: this.list.map(({ items, aside, ...c }) => {
        const keys = new Map(), names = [];
        const at = (k, n) => { let i = keys.get(k); if (i === undefined) { i = names.length; keys.set(k, i); names.push([k, n.category, n.name, ...(n.type === undefined ? [] : [n.type])]); } return i; };
        const r = (p) => p.map((v) => Math.round(v * 1e4) / 1e4);
        return {
          ...c,
          clashes: [...items, ...aside].map((x) => {
            const row = [at(x.a, x.names.a), at(x.b, x.names.b), x.value == null ? null : Math.round(x.value * 1e5) / 1e5, r(x.at), STATUSES.indexOf(x.status), x.since,
              x.note, x.from ? r(x.from) : 0, x.to ? r(x.to) : 0,
              x.through || x.crosses || x.was ? { ...(x.through ? { through: true } : {}), ...(x.crosses ? { crosses: true } : {}), ...(x.was ? { was: STATUSES.indexOf(x.was) } : {}) } : 0];
            while (!row.at(-1)) row.pop();   // (what a Clash has not, at the end, is not written)
            return row;
          }),
          elements: names,
        };
      }),
    };
  }
}

/** The worst first: the deepest, the nearest, the lowest; the resolved last. */
const worse = (kind) => (x, y) => (x.status === 'resolved') - (y.status === 'resolved')
  || (KIND[kind].most ? (y.value ?? Infinity) - (x.value ?? Infinity) || 0 : x.value - y.value);

/** A check's Clashes put where they belong: aside those of what it leaves out by hand, the others in items, the worst first. */
function sift(c) {
  const pairs = new Set(c.skip.map(([a, b]) => pairOf(a, b))), out = leavesOut(c.out), all = [...c.items, ...c.aside];
  const off = (x) => pairs.has(pairOf(x.names.a.category, x.names.b.category)) || ['a', 'b'].some((k) => out({ key: x[k], d: { type: typeOf(x.names[k]) } }));
  c.items = [];
  c.aside = [];
  for (const x of all) (off(x) ? c.aside : c.items).push(x);
  c.items.sort(worse(c.kind));
}

/** Whether an Element of a check can be A in one Clash and B in the next: its Sides are the same, or have Elements in common. */
export function mixed(c) {
  if (JSON.stringify(c.a) === JSON.stringify(c.b)) return true;
  const inB = new Set(c.items.map((x) => x.b));
  return c.items.some((x) => inB.has(x.a));
}

/**
 * Groups of Clashes, the biggest first: [{ key, label, items }]. by: 'categories', 'types',
 * 'element' (each Element with all of its Clashes: a Clash is in two groups), 'a', 'b', 'level',
 * 'status'; of(key): the Element there now, or undefined.
 */
export function grouped(items, by, of) {
  const groups = new Map();
  const put = (x, key, label) => { const g = groups.get(key); if (g) g.items.push(x); else groups.set(key, { key, label, items: [x] }); };
  for (const x of items) {
    if (by === 'element') { for (const k of ['a', 'b']) put(x, x[k], x.names[k].name); continue; }
    let key, label;
    if (by === 'types') {
      const [p, q] = ['a', 'b'].map((k) => of(x[k])?.d.type || x.names[k].name);
      key = pairOf(p, q);
      label = `${p} × ${q}`;
    } else if (by === 'status') { key = x.status; label = STATUS_LABELS[key]; } else if (by === 'level') { key = label = String(of(x.a)?.d.level || of(x.b)?.d.level || '(no level)'); } else if (by === 'a' || by === 'b') { key = x[by]; label = x.names[by].name; } else {
      key = pairOf(x.names.a.category, x.names.b.category);
      label = `${x.names.a.category} × ${x.names.b.category}`;
    }
    put(x, key, label);
  }
  const list = [...groups.values()];
  return by === 'status' ? STATUSES.map((s) => groups.get(s)).filter(Boolean) : list.sort((p, q) => q.items.length - p.items.length);
}

// ---------- saved data, read back ----------
function clean(spec) {
  const out = {};
  if (spec.name !== undefined) out.name = String(spec.name).trim();
  for (const s of ['a', 'b']) if (spec[s]) out[s] = readSide(spec[s]);
  if (KINDS.includes(spec.kind)) out.kind = spec.kind;
  if (Number.isFinite(spec.limit) && spec.limit > 0) out.limit = spec.limit;
  if (spec.usual !== undefined) out.usual = !!spec.usual;
  if (Array.isArray(spec.skip)) out.skip = spec.skip.filter((p) => Array.isArray(p) && p.length === 2).map((p) => p.map(String));
  if (Array.isArray(spec.out)) out.out = spec.out.filter((o) => o && typeof o === 'object' && (o.type || o.key)).map(readOut);
  return out;
}
const readOut = (o) => (o.type ? { type: String(o.type) } : { key: String(o.key), category: String(o.category ?? ''), name: String(o.name ?? '') });
const texts = (v) => (Array.isArray(v) ? v.map(String) : null);
function readSide(s) {
  const link = typeof s?.link === 'string' ? { link: s.link } : {};
  const without = s?.without && typeof s.without === 'object' ? { without: { keys: texts(s.without.keys) ?? [], files: texts(s.without.files) ?? [] } } : {};
  return newSide({ file: s?.file ? String(s.file) : null, ...link, categories: texts(s?.categories), keys: texts(s?.keys), filter: s?.filter && typeof s.filter === 'object' ? s.filter : null, ...without });
}
const point = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
function readCheck(c) {
  if (!c || typeof c.id !== 'string') return null;
  const check = {
    id: c.id, ...newAsk(clean(c)),
    run: c.run && typeof c.run === 'object' && c.run.files ? { at: String(c.run.at ?? ''), files: { ...c.run.files }, names: { ...c.run.names }, asked: String(c.run.asked ?? '') } : null,
    items: [], aside: [],
  };
  const name = (i) => { const e = c.elements?.[i]; return Array.isArray(e) ? { key: String(e[0]), name: { category: String(e[1] ?? ''), name: String(e[2] ?? ''), ...(e.length > 3 ? { type: String(e[3] ?? '') } : {}) } } : null; };
  for (const x of Array.isArray(c.clashes) ? c.clashes : []) {
    if (!Array.isArray(x)) continue;
    const [i, j, value, at, status, since, note, from, to, more] = x, a = name(i), b = name(j);
    if (!a || !b || !point(at) || !(value === null || Number.isFinite(value))) continue;
    check.items.push({ a: a.key, b: b.key, value, at, ...(point(from) && point(to) ? { from, to } : {}), ...(more?.through ? { through: true } : {}), ...(more?.crosses ? { crosses: true } : {}), ...(STATUSES[more?.was] ? { was: STATUSES[more.was] } : {}), status: STATUSES[status] ?? 'new', note: String(note ?? ''), since: String(since ?? ''), names: { a: a.name, b: b.name } });
  }
  sift(check);
  return check;
}
