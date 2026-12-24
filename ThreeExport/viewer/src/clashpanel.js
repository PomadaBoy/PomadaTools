// The Clashes card (CONTEXT.md: Clash check, Clash): the checks, the form that asks one, its run,
// and the list of what it found. A Clash clicked is shown in the model: its two Elements in
// colour, the rest Ghosts (look.js setFocus), the lines where they cross and how deep, and the
// camera there. The checks themselves are clashes.js, the run clashrun.js.
import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { trianglesOf } from './areascene.js';
import { makeBody } from './body.js';
import { crossLines } from './clash.js';
import { Clashes, checkName, grouped, hasBody, KIND, leavesOut, mixed, MOST, nearness, NEARNESS, newAsk, newSide, onSide, seen, STATUSES, STATUS_LABELS, typeOf } from './clashes.js';
import { runCheck, workersFor } from './clashrun.js';
import { filterActive, matches, readFilter } from './filter.js';
import { fileOfKey } from './keys.js';
import { numbers } from './partscene.js';
import * as U from './units.js';
import { xlsx } from './xlsx.js';

/** The two Elements' colours: apart from each other for every reader, from a Ghost's grey and the blue of what is selected. */
export const CLASH_COLOURS = { a: '#eb6834', b: '#7a5cf0' };
const LINE = '#e01b24';
/** The bigger of the two is this solid, so what is in it shows. */
const THROUGH = 0.45;
/** Rows of a group drawn at once. */
const ROWS = 100;
/** Types listed at once in the form, to leave one out. */
const TYPES = 60;
/** A list no longer than this has all its groups open. */
const SHORT = 30;
const GROUPS = { categories: 'Categories', types: 'Types', element: 'Element', a: 'Element of A', b: 'Element of B', level: 'Level', status: 'Status' };

/** A small length as a clash is read: "20 mm" where the unit is metres, else as the unit has it. */
export const clashLength = (m) => (U.unitOf('length') === 'm' && Math.abs(m) < 0.9995 ? `${Math.round(m * 1000) || 0} mm` : U.len(m));
/** The same as exact as it was typed, for the limit's field: what is written there is read back. */
const limitText = (m) => (U.unitOf('length') === 'm' && Math.abs(m) < 0.9995 ? `${U.exact(m * 1000)} mm` : `${U.lenExact(m)} ${U.unitOf('length')}`);
/** A typed array's bytes in a number (FNV-1a, 32 bits at a time where they allow it), on from another. */
function hashed(a, h) {
  const by4 = a.byteOffset % 4 === 0 && a.byteLength % 4 === 0, w = by4 ? new Uint32Array(a.buffer, a.byteOffset, a.byteLength / 4) : new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  for (let i = 0; i < w.length; i++) h = Math.imul(h ^ w[i], 16777619);
  return h;
}
/** What was measured by a check of that kind, in words for a row. */
export function valueText(x, kind) {
  if (x.value == null || x.crosses) return 'cross';
  if (kind !== 'distance') return `${x.through ? 'through ' : ''}${clashLength(x.value)}`;
  return { overlap: `${clashLength(-x.value)} deep`, touch: 'touch', gap: clashLength(x.value) }[nearness(x)];
}

/**
 * v: what the card needs of the viewer: esc, noteIn, overlay, marks, camera, controls, 
 *   elements, models (the lists), byKey, look, selection, nameOf(e), select(e),
 *   unselect(), filterNow(): the filter as a View saves it, null when it is off; resolveName,
 *   isolated(): whether only what is isolated by hand can show, card(open): this card,
 *   free(): the middle of the view no card covers (x, y: -1 to 1) and its share of it (w, h: to 1),
 *   survey(p): [x, y, z] for a point of the scene, fly(position, target, animate), apply(): the Look drawn again,
 *   unexplode(): the model put together, returns how far apart it was; explode(that), invalidate(), changed(): the checks are not in the file yet, step(step): into the Undo history,
 *   dropStep(step), saveFile(blob, name), fileBase(), isPhone()
 */
export function clashPanel(v, saved) {
  const { esc } = v, root = document.querySelector('#clashes'), $ = (s) => root.querySelector(s);
  const checks = new Clashes(saved);
  const steps = new WeakSet();
  let form = null;            // the check being asked: { id or null for a new one, a, b, kind, limit, usual, name, skip, out,
                              //   open: the side whose categories are open, leaving: whether the types are, find: what is typed to find one, fresh: as it opened }
  let types = new Map();      // the types on the form's sides, left out or not: name -> { n, categories }
  let running = null;         // { abort, id, text }
  let now = null;             // the Clash looked at: { id: its check's, x, g: the key of the group it is looked at in }
  let by = 'categories';
  let asking = null;          // the Element of the Clash looked at ('a', 'b') whose Leave out is open
  const on = new Set(['new', 'active']);   // the statuses listed
  const near = new Set(['overlap', 'gap']);   // of a check of distances: which are listed
  const open = new Set(), more = new Map();   // groups open, and how many rows each shows
  const had = new Set();      // the groups this list has had: one not among them, in a short list, is opened
  let apart = 0;              // how far the model was exploded before a Clash was looked at
  let anew = true;            // another list: its groups closed, or all open when it is short
  let groups = [];

  const files = () => new Map(v.models.map((r) => [r.key, r.name]));
  const contents = new WeakMap();   // a File's root, a geometry -> its content in a number
  /** A File's content as far as Clashes go, in a word: each Element's key, place and shape. Read once: another version is another root. */
  function contentOf(rec) {
    let all = contents.get(rec.root);
    if (all !== undefined) return all;
    all = 0;
    const place = new Float32Array(16);
    for (const e of v.elements.slice(rec.first, rec.first + rec.count)) {
      for (let i = 0; i < e.key.length; i++) all = Math.imul(all ^ e.key.charCodeAt(i), 16777619);
      // (its node as the file has it: explode moves it)
      place.set(e.obj.matrix.elements);
      place.set(e.orig.toArray(), 12);
      all = hashed(place, all);
      for (const m of e.meshes) {
        let shape = contents.get(m.geometry);
        if (shape === undefined) {
          const { index } = m.geometry, attr = m.geometry.getAttribute('position');
          contents.set(m.geometry, shape = hashed((attr.data ?? attr).array, index ? hashed(index.array, 7) : 7));
        }
        if (m !== e.obj) all = hashed(place.fill(0).map((_, i) => m.matrix.elements[i]), all);
        all = Math.imul(all ^ shape, 16777619);
      }
    }
    contents.set(rec.root, all = (all >>> 0).toString(36));
    return all;
  }
  const filesNow = () => new Map(v.models.map((r) => [r.key, seen(r, contentOf(r))]));
  const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
  const note = (text, button = null, error = false) => v.noteIn($('#cl-note'), text, button, error);

  // ---------- the card ----------
  for (const [k, colour] of Object.entries(CLASH_COLOURS)) root.style.setProperty(`--cl-${k}`, colour);
  root.innerHTML = `
    <header class="f-head">
      <h2>Clashes</h2>
      <span style="margin-right: auto"></span>
      <button id="cl-close" class="icon" type="button" title="Close" aria-label="Close clashes">×</button>
    </header>
    <div class="f-body">
      <div id="cl-bar" class="ctl-row">
        <select id="cl-pick" class="field" aria-label="Clash check"></select>
        <button id="cl-new" class="ghost" type="button" title="Another check">+ New</button>
      </div>
      <form id="cl-form" class="cl-form" hidden></form>
      <div id="cl-busy" hidden><progress id="cl-prog" max="1" value="0" aria-label="Progress"></progress><div class="ctl-row"><span id="cl-busy-text" class="note" role="status"></span><button id="cl-stop" class="ghost" type="button">Stop</button></div></div>
      <p id="cl-note" class="note" role="status"></p>
      <div id="cl-res" hidden>
        <div class="ctl-row cl-acts"><button id="cl-run" class="ghost" type="button"></button><button id="cl-edit" class="ghost" type="button">Edit</button><button id="cl-xlsx" class="ghost" type="button" title="The clashes listed below, with the elements' IDs and the coordinates">Excel</button><button id="cl-del" class="link" type="button">Delete check</button></div>
        <p id="cl-old" class="note cl-old" role="status" hidden></p>
        <p id="cl-left" class="note" hidden></p>
        <div id="cl-status" class="cl-chips" role="group" aria-label="Statuses listed"></div>
        <div id="cl-near" class="cl-chips" role="group" aria-label="Which of them are listed"></div>
        <label class="ctl-row" id="cl-by-row">Group by <select id="cl-by" class="field"></select></label>
        <div id="cl-list"></div>
      </div>
    </div>`;

  // ---------- the form ----------
  const sideOf = (s) => (s.keys ? 'keys' : s.filter || s.without ? 'was' : !s.file ? 'all' : s.link === undefined ? `f:${s.file}` : `l:${s.file}:${s.link}`);
  const linksOf = (rec) => [...new Set(v.elements.slice(rec.first, rec.first + rec.count).map((e) => e.d.link ?? ''))].filter(Boolean).sort();
  function sources(side) {
    const at = sideOf(side), out = [];
    const opt = (value, text) => out.push(`<option value="${esc(value)}"${value === at ? ' selected' : ''}>${esc(text)}</option>`);
    if (v.models.length !== 1) opt('all', 'All files');
    for (const r of v.models) {
      opt(`f:${r.key}`, r.name);
      const links = linksOf(r);
      if (links.length) { opt(`l:${r.key}:`, `${r.name}, without its links`); for (const l of links) opt(`l:${r.key}:${l}`, `Link: ${l}`); }
    }
    if (side.keys) opt('keys', `${plural(side.keys.length, 'element')}, as chosen`);
    const was = side.filter || side.without, still = was && asShown(side);
    if (was) { const text = still ? 'What is shown now' : 'What was shown when chosen'; opt('was', side.file && v.models.length > 1 ? `${files().get(side.file) ?? 'A file'}: ${text[0].toLowerCase()}${text.slice(1)}` : text); }
    const n = v.selection.all.filter((e) => !e.area).length;
    if (n) opt('selected', `Selected (${n.toLocaleString()})`);
    if (!still || side.file) opt('shown', 'What is shown now');
    return out.join('');
  }
  /** Whether a Side taken from what was shown is what is shown still. */
  function asShown(side) {
    const { filter, without } = shownNow(side.file);
    return JSON.stringify([filter, without]) === JSON.stringify([side.filter, side.without]);
  }
  const passes = (s) => {
    const f = readFilter(s);
    if (s.files) f.excluded.file = new Set(v.models.filter((r) => s.files.includes(r.key)).map((r) => r.name));
    const on = (x) => !filterActive(f) || matches(x, f, v.resolveName) !== (s.mode === 'hide');
    // one cut by the Zones is on it when any of its Parts is: they have the Zone, and values of their own
    return (e) => [e, ...(e.parts ?? [])].some((x) => !x.absent && on(x));
  };
  const members = (side) => onSide(side, v.elements, passes).filter((e) => e.meshes.length);
  /** The Elements on a Side of a check (or the form), without those it leaves out by hand. */
  const checked = (c, side) => { const out = leavesOut(c.out); return members(side).filter((e) => !out(e)); };

  function sideHtml(k) {
    const s = form[k], chosen = !!s.keys, inAll = checked(form, { ...s, categories: null }), counts = new Map();
    for (const e of inAll) counts.set(String(e.d.category), (counts.get(String(e.d.category)) ?? 0) + 1);
    // those asked for that are not here now stay on the list, to be unticked
    for (const c of s.categories ?? []) if (!counts.has(c)) counts.set(c, 0);
    const list = [...counts].sort(([x], [y]) => x.localeCompare(y)), taken = s.categories && new Set(s.categories);
    const n = checked(form, s).length, ticked = taken ? list.filter(([c]) => taken.has(c)).length : list.length;
    const part = s.filter || s.without, many = part ? `${n.toLocaleString()} of ${plural(members(newSide({ file: s.file })).length, 'element')}` : plural(n, 'element');
    const why = [s.filter && 'by the filter', s.without && 'without what is hidden'].filter(Boolean).join(', ');
    return `<div class="cl-side" role="group" aria-label="Side ${k.toUpperCase()}" data-side="${k}"><span class="cl-ab"><i class="cl-sw ${k}"></i>${k.toUpperCase()}</span>
      <select class="field" data-src aria-label="Side ${k.toUpperCase()}: which elements">${sources(s)}</select>
      ${chosen ? `<p class="note">${plural(n, 'element')}</p>` : `<details class="facet cl-cats"${form.open === k ? ' open' : ''}><summary>${ticked === list.length ? 'All categories' : `${ticked} of ${list.length} categories`} <span class="off">${many}</span></summary>
        <div class="cl-ticks"><div class="ctl-row"><button type="button" class="link" data-ticks="all">All</button><button type="button" class="link" data-ticks="none">None</button></div>
        ${list.map(([c, m]) => `<label><input type="checkbox" data-cat="${esc(c)}"${!taken || taken.has(c) ? ' checked' : ''}> <span class="nm">${esc(c)}</span> <span class="n">${m.toLocaleString()}</span></label>`).join('')}</div></details>${part ? `<p class="note">${why[0].toUpperCase()}${why.slice(1)}${asShown(s) ? '' : ', as it was when chosen'}</p>${unread(s)}` : ''}`}</div>`;
  }
  /** What a Side's filter asks that can't be read (a rule saved when 1.234,5 was a number): said, as it finds nothing. */
  const unreadOf = (s) => v.rulesUnread(s.filter).map((r) => `A rule of its filter can’t be read: ${r}`);
  const unread = (s) => unreadOf(s).map((t) => `<p class="note own-note error">${esc(t)}</p>`).join('');
  /** What is left out by hand: the types to choose from, and what is chosen, to put back. */
  function leaveHtml() {
    types = new Map();
    for (const e of new Set([...members(form.a), ...members(form.b)])) {
      if (!e.d.type) continue;
      const t = types.get(e.d.type) ?? { n: 0, categories: new Set() };
      t.n++;
      t.categories.add(String(e.d.category));
      types.set(e.d.type, t);
    }
    const chip = (attr, text) => `<button type="button" class="ghost" ${attr} title="Put it back: check it again">${esc(text)} ×</button>`;
    const chips = [
      ...form.out.map((o, i) => chip(`data-in="${i}"`, o.type ? `${o.type} (${(types.get(o.type)?.n ?? 0).toLocaleString()})` : `${o.name} ${v.byKey.get(o.key)?.d.id ?? ''}`.trim())),
      ...form.skip.map(([a, b], i) => chip(`data-skip="${i}"`, `${a} × ${b}`)),
    ];
    return `<details class="facet cl-leave"${form.leaving ? ' open' : ''}><summary>Leave out a type</summary>
        <input id="cl-find" class="field" type="search" placeholder="Find a type" aria-label="Find a type" autocomplete="off" value="${esc(form.find ?? '')}">
        <div id="cl-types" class="cl-ticks">${typesHtml()}</div></details>
      ${chips.length ? `<div class="cl-skips"><span class="note">Left out:</span>${chips.join('')}</div>` : ''}`;
  }
  function typesHtml() {
    const asked = (form.find ?? '').trim().toLowerCase(), gone = new Set(form.out.map((o) => o.type));
    const list = [...types].filter(([t]) => !gone.has(t) && t.toLowerCase().includes(asked)).sort(([x], [y]) => x.localeCompare(y));
    return list.slice(0, TYPES).map(([t, { n, categories }]) => `<button type="button" data-type="${esc(t)}" title="Leave it out"><span class="nm">${esc(t)}</span><span class="cats">${esc([...categories].sort().join(', '))}</span><span class="n">${n.toLocaleString()}</span></button>`).join('')
      + (list.length > TYPES ? `<p class="note">…and ${(list.length - TYPES).toLocaleString()} more. Type to find one.</p>` : list.length ? '' : `<p class="note">${asked ? 'No type called that.' : 'No type.'}</p>`);
  }
  function renderForm() {
    const el = $('#cl-form');
    el.hidden = !form;
    if (!form) { el.innerHTML = ''; return; }
    const lists = ['.cl-cats[open] .cl-ticks', '#cl-types'], at = lists.map((s) => el.querySelector(s)?.scrollTop ?? 0);
    const ghost = checkName({ ...form, name: '' }, files());
    el.innerHTML = `${sideHtml('a')}${sideHtml('b')}
      <div class="ctl-row cl-ask"><select id="cl-kind" class="field" aria-label="What is a clash">${Object.entries(KIND).map(([k, { ask: t }]) => `<option value="${k}"${k === form.kind ? ' selected' : ''}>${t}</option>`).join('')}</select>
        <input id="cl-limit" class="field" autocomplete="off" aria-label="Limit" value="${esc(form.typed ?? limitText(form.limit))}"></div>
      <p class="note">${KIND[form.kind].note}</p>
      <label class="cl-usual" title="Reinforcement and anything but reinforcement, as bars are always in concrete; insulation and the pipe or duct it is on; a Revit Part and the element it was made from, when the view exported shows both"><input type="checkbox" id="cl-usual"${form.usual ? ' checked' : ''}> Leave out what belongs in each other: bars (checked against bars only), insulation on pipes, Revit Parts in their element</label>
      ${leaveHtml()}
      <input id="cl-name" class="field" autocomplete="off" aria-label="Name of the check" placeholder="${esc(ghost)}" value="${esc(form.name)}">
      <div class="ctl-row"><button id="cl-go" class="primary" type="submit">Check</button>${checks.list.length ? '<button id="cl-cancel" class="ghost" type="button">Cancel</button>' : ''}</div>`;
    lists.forEach((s, i) => { const list = el.querySelector(s); if (list) list.scrollTop = at[i]; });
  }
  /**
   * What a new check starts as: the first File against the second, or the one there is in itself;
   * while a filter is on, what it shows of them.
   */
  function blank() {
    let [a, b = a] = v.models.map((r) => newSide({ file: r.key }));
    if (v.filterNow()) {
      const all = shownNow(), some = all.keys ? [] : v.models.filter((r) => members({ ...all, file: r.key }).length);
      [a, b] = some.length > 1 ? some.map((r) => shownNow(r.key)) : [all, all];
    }
    return newAsk({ id: null, a: newSide(a), b: newSide(b), fresh: true });
  }
  /** The form open: for a new check, or one there is. */
  function ask(c = null) {
    leave();
    form = c ? JSON.parse(JSON.stringify({ id: c.id, name: c.name, a: c.a, b: c.b, kind: c.kind, limit: c.limit, usual: c.usual, skip: c.skip, out: c.out })) : blank();
    note('');
    render();
  }
  function setSource(k, value) {
    const s = form[k], was = s.categories;
    form.open = null;
    if (value === 'keys' || value === 'was') return;
    if (value === 'selected') form[k] = newSide({ keys: v.selection.all.filter((e) => !e.area).map((e) => (e.part ? e.of : e).key).filter((x, i, all) => all.indexOf(x) === i) });
    else if (value === 'shown') form[k] = shownNow();
    else if (value === 'all') form[k] = newSide({ categories: was });
    else {
      const [, how, file, link] = /^([fl]):([^:]*):?(.*)$/s.exec(value);
      form[k] = newSide({ file, ...(how === 'l' ? { link } : {}) });
      const have = new Set(members({ ...form[k], categories: null }).map((e) => String(e.d.category)));
      if (was?.some((c) => have.has(c))) form[k].categories = was.filter((c) => have.has(c));
    }
  }
  /**
   * What is shown now (of one File), as a Side: the filter, and what is hidden by hand or switched
   * off left out, so what comes with a newer version is on it too. Isolated by hand: those Elements only.
   */
  function shownNow(file = null) {
    const bodies = v.elements.filter((e) => hasBody(e.d.category) && (!file || e.model.key === file)), shown = (e) => (e.parts?.length ? e.parts : [e]).some((x) => v.look.of(x) === 'shown');
    if (v.isolated()) return newSide({ keys: bodies.filter(shown).map((e) => e.key) });
    const f = v.filterNow(), names = f?.excluded.file ?? [], filter = f && { ...f, files: v.models.filter((r) => names.includes(r.name)).map((r) => r.key) }, on = filter ? passes(filter) : () => true;
    const without = { keys: bodies.filter((e) => !e.model.hidden && on(e) && !shown(e)).map((e) => e.key), files: v.models.filter((r) => r.hidden && (!file || r.key === file)).map((r) => r.key) };
    const some = without.keys.length || without.files.length;
    if (!filter && !some) return newSide({ file: file ?? (v.models.length === 1 ? v.models[0].key : null) });
    return newSide({ file, filter, ...(some ? { without } : {}) });
  }
  function readLimit() {
    const t = $('#cl-limit').value, m = U.readLength(t);
    if (m > 0) { form.limit = m; form.typed = null; return true; }
    form.typed = t;
    return false;
  }
  /** What the limit's field has can't be read: why, and how to write it. */
  const limitWrong = () => { const why = U.whyNot('length', form.typed); note(why ? `${why}.` : 'Type a length such as 10 mm, or 4.5 m.', null, true); };
  $('#cl-form').addEventListener('change', (ev) => {
    const t = ev.target, k = t.closest('[data-side]')?.dataset.side;
    if (t.id === 'cl-find' || !form) return;
    form.fresh = false;
    if (t.matches('[data-src]')) setSource(k, t.value);
    else if (t.dataset.cat !== undefined) {
      const boxes = [...t.closest('.cl-ticks').querySelectorAll('[data-cat]')], ticked = boxes.filter((b) => b.checked).map((b) => b.dataset.cat);
      form[k].categories = ticked.length === boxes.length ? null : ticked;
      form.open = k;
    } else if (t.id === 'cl-kind') { form.kind = t.value; form.limit = KIND[t.value].limit; form.typed = null; } else if (t.id === 'cl-usual') { form.usual = t.checked; return; } else if (t.id === 'cl-name') { form.name = t.value.trim(); return; } else if (t.id === 'cl-limit') { if (readLimit()) { note(''); t.value = limitText(form.limit); } else limitWrong(); return; } else return;
    const id = t.id, cat = t.dataset.cat;
    renderForm();
    (cat !== undefined ? [...root.querySelectorAll(`[data-side="${k}"] [data-cat]`)].find((b) => b.dataset.cat === cat) : id ? $(`#${id}`) : $(`[data-side="${k}"] [data-src]`))?.focus({ preventScroll: true });
  });
  $('#cl-form').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    const k = b.closest('[data-side]')?.dataset.side;
    form.fresh = false;
    if (b.dataset.type !== undefined) {
      const at = [...$('#cl-types').querySelectorAll('[data-type]')].indexOf(b);
      form.out.push({ type: b.dataset.type });
      form.leaving = true;
      renderForm();
      const rows = $('#cl-types').querySelectorAll('[data-type]');
      rows[Math.min(at, rows.length - 1)]?.focus({ preventScroll: true });
    } else if (b.dataset.in) { form.out.splice(Number(b.dataset.in), 1); renderForm(); } else if (b.dataset.ticks) { form[k].categories = b.dataset.ticks === 'all' ? null : []; form.open = k; renderForm(); } else if (b.dataset.skip) { form.skip.splice(Number(b.dataset.skip), 1); renderForm(); } else if (b.id === 'cl-cancel') { form = null; note(''); render(); }
  });
  $('#cl-form').addEventListener('input', (ev) => {
    if (ev.target.id !== 'cl-find') return;
    form.find = ev.target.value;
    $('#cl-types').innerHTML = typesHtml();
  });
  $('#cl-form').addEventListener('keydown', (ev) => {
    if (ev.target.id !== 'cl-find' || ev.key !== 'Enter') return;
    ev.preventDefault();   // (not the check run)
    if (ev.target.value.trim()) $('#cl-types [data-type]')?.click();
  });
  $('#cl-form').addEventListener('toggle', (ev) => {
    if (!form) return;
    if (ev.target.matches?.('.cl-leave')) form.leaving = ev.target.open;
    if (!ev.target.matches?.('.cl-cats')) return;
    const k = ev.target.closest('[data-side]').dataset.side;
    if (ev.target.open) form.open = k; else if (form.open === k) form.open = null;
  }, true);
  $('#cl-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    form.name = $('#cl-name').value.trim();
    if (!readLimit()) { limitWrong(); $('#cl-limit').focus(); return; }
    for (const k of ['a', 'b']) if (!checked(form, form[k]).length) { note(emptySide(form, k), null, true); return; }
    const { id, ...spec } = form;
    let c = id && checks.get(id);
    if (c) nameNow(c);
    if (c) done(checks.edit(id, spec).step, ''); else {
      const r = checks.add(spec);
      c = r.check;
      done(r.step, '');
    }
    form = null;
    run(c);
  });

  const emptySide = (c, k) => [members(c[k]).length ? `All of side ${k.toUpperCase()} is left out.` : `Nothing is on side ${k.toUpperCase()}.`, ...unreadOf(c[k])].join(' ');

  // ---------- a run ----------
  const shapes = new WeakMap();   // geometry -> its positions in order
  /** An Element's meshes for body.js, as built. */
  function meshesOf(e) {
    const back = new THREE.Matrix4().makeTranslation(-e.offset.x, -e.offset.y, -e.offset.z);
    return e.meshes.map((m) => {
      const attr = m.geometry.getAttribute('position');
      let positions = shapes.get(m.geometry);
      if (!positions) shapes.set(m.geometry, positions = numbers(attr));
      return { positions, index: m.geometry.index?.array ?? null, matrix: new THREE.Matrix4().multiplyMatrices(back, m.matrixWorld).elements };
    });
  }
  async function run(c) {
    if (running) return;
    leave();
    const list = v.elements, no = new Map(list.map((e, i) => [e, i])), where = filesNow(), abort = new AbortController();
    const [sideA, sideB] = [c.a, c.b].map((s) => checked(c, s).map((e) => no.get(e)));
    if (!sideA.length || !sideB.length) {
      const gone = checks.since(c, where).gone.map((k) => nameOfFile(c, k)).join(', ');
      note(`${gone ? `Nothing is on side ${sideA.length ? 'B' : 'A'}: ${gone} is not in the scene.` : emptySide(c, sideA.length ? 'b' : 'a')} ${c.run ? 'What was found before stays.' : ''}`.trim(), null, true);
      checks.current = c.id;
      render();
      return;
    }
    running = { abort, id: c.id };
    checks.current = c.id;
    $('#cl-prog').removeAttribute('value');
    $('#cl-busy-text').textContent = 'Finding what may meet…';
    note('');
    render();
    const t0 = performance.now();
    let r = null, error = null;
    try {
      const skips = checks.skips(c);
      let hits = 0;
      r = await runCheck({
        boxes: list.map((e) => [...e.box0.min.toArray(), ...e.box0.max.toArray()]), sideA, sideB, kind: c.kind, limit: c.limit,
        meshes: (n) => meshesOf(list[n]), triangles: (n) => trianglesOf(list[n]), skip: (a, b) => skips(list[a], list[b]),
        workers: workersFor(navigator.hardwareConcurrency, v.isPhone()), signal: abort.signal,
        progress: (n, of, found) => {
          hits = found ?? hits;
          $('#cl-prog').value = of ? n / of : 1;
          $('#cl-busy-text').textContent = `${n.toLocaleString()} of ${plural(of, 'pair')}, ${plural(hits, 'clash', 'clashes')}`;
        },
      });
    } catch (err) { console.error(err); error = err; }
    running = null;
    if (!checks.get(c.id)) { render(); return; }
    if (error) { note(`The check stopped: ${error.message}.`, { label: 'Try again', run: () => run(c) }, true); render(); return; }
    if (!r) { note('Stopped. What was found before stays.', { label: 'Run it', run: () => run(c) }); render(); return; }
    // (Elements taken out of the scene meanwhile are none)
    const found = r.found.map(([i, j, m]) => ({ a: list[i], b: list[j], m })).filter(({ a, b }) => a && b)
      .map(({ a, b, m }) => ({ a: a.key, b: b.key, ...m, names: { a: named(a), b: named(b) } }));
    const ran = c.run, told = checks.take(c.id, found, { at: new Date().toISOString(), files: where, called: files() });
    anew = true;
    v.changed();
    const s = (performance.now() - t0) / 1000, bits = [];
    if (told.fresh && ran) bits.push(`${told.fresh.toLocaleString()} new`);
    if (told.back) bits.push(`${told.back.toLocaleString()} back`);
    if (told.resolved) bits.push(`${told.resolved.toLocaleString()} resolved`);
    if (told.more) bits.push(`the ${told.more.toLocaleString()} least are not kept (${MOST.toLocaleString()} at most)`);
    note(`${plural(r.pairs, 'pair')} checked in ${s < 9.95 ? s.toFixed(1) : Math.round(s)} s${told.found ? '' : ': no clash'}${bits.length ? `: ${bits.join(', ')}` : ''}.${[...new Set([...unreadOf(c.a), ...unreadOf(c.b)])].map((t) => ` ${t}`).join('')}`);
    render();
  }
  function named(e) {
    const name = String(v.nameOf(e)), type = String(e.d.type ?? '');
    return { category: String(e.d.category ?? ''), name, ...(type === name ? {} : { type }) };
  }
  /** What a check's Clashes call their Elements, as they are in the scene now: what is left out goes by it. */
  function nameNow(c) {
    for (const x of [...c.items, ...c.aside]) for (const k of ['a', 'b']) { const e = v.byKey.get(x[k]); if (e) x.names[k] = named(e); }
  }
  $('#cl-stop').addEventListener('click', () => running?.abort.abort());

  // ---------- what was found ----------
  const listed = (c) => c.items.filter((x) => (on.has(x.status) && (c.kind !== 'distance' || near.has(nearness(x)))) || x === now?.x);
  /** What a check leaves out by hand, in words, or ''. */
  function leftText(c) {
    const all = [...c.out.map((o) => o.type ?? o.name), ...c.skip.map((p) => p.join(' × '))];
    return all.length ? `Left out: ${all.slice(0, 4).join(', ')}${all.length > 4 ? ` and ${all.length - 4} more` : ''}` : '';
  }
  function render() {
    const c = checks.shown, busy = !!running;
    if (!checks.list.length && !busy && !form && !root.hidden && v.models.length) form = blank();   // nothing to list: the form
    $('#cl-bar').hidden = !checks.list.length || !!form;
    $('#cl-pick').innerHTML = checks.list.map((x) => `<option value="${x.id}"${x === c ? ' selected' : ''}>${esc(checkName(x, files()))}</option>`).join('');
    $('#cl-pick').disabled = $('#cl-new').disabled = busy;
    renderForm();
    $('#cl-busy').hidden = !busy;
    $('#cl-res').hidden = !c || !!form || busy;
    const left = checks.list.reduce((n, x) => { const k = checks.counts(x); return n + k.new + k.active; }, 0), badge = document.querySelector('#tb-clashes-n');
    badge.hidden = !left;
    badge.textContent = left > 999 ? '999+' : String(left);
    if (!c || form || busy) { groups = []; $('#cl-list').innerHTML = ''; return; }
    $('#cl-run').textContent = c.run ? 'Run again' : 'Run';
    $('#cl-edit').title = `${KIND[c.kind].ask} ${clashLength(c.limit)}`;
    const old = outOfDate(c);
    $('#cl-old').hidden = !old;
    $('#cl-old').textContent = old;
    $('#cl-left').textContent = leftText(c);
    $('#cl-left').hidden = !leftText(c);
    const n = checks.counts(c);
    $('#cl-status').innerHTML = STATUSES.map((s) => `<button type="button" data-st="${s}" aria-pressed="${on.has(s)}"${n[s] ? '' : ' hidden'}><i class="cl-dot ${s}"></i>${STATUS_LABELS[s]} <b>${n[s].toLocaleString()}</b></button>`).join('');
    const how = { overlap: 0, touch: 0, gap: 0 };
    if (c.kind === 'distance') for (const x of c.items) if (on.has(x.status)) how[nearness(x)]++;
    $('#cl-near').hidden = c.kind !== 'distance' || !c.items.length;
    $('#cl-near').innerHTML = Object.entries(NEARNESS).map(([k, label]) => `<button type="button" data-near="${k}" aria-pressed="${near.has(k)}">${label} <b>${how[k].toLocaleString()}</b></button>`).join('');
    $('#cl-by-row').hidden = !c.items.length;
    const one = mixed(c), ways = Object.keys(GROUPS).filter((k) => (one ? k !== 'a' && k !== 'b' : k !== 'element'));
    if (!ways.includes(by)) by = one ? 'element' : 'a';
    $('#cl-by').innerHTML = ways.map((k) => `<option value="${k}"${k === by ? ' selected' : ''}>${GROUPS[k]}</option>`).join('');
    renderList(c);
  }
  /** What a File of a check is called; one taken out, as it was when the check ran. */
  const nameOfFile = (c, k) => files().get(k) ?? c.run?.names[k] ?? 'a file';
  /** Why a check's last run is not of what is here now, in words, or ''. */
  function outOfDate(c) {
    if (!c.run) return '';
    const { changed, added, gone } = checks.since(c, filesNow()), called = (list) => list.map((k) => nameOfFile(c, k)).join(', ');
    const why = [checks.changed(c) && 'The check was changed since it ran.', changed.length && `Moved or replaced since it ran: ${called(changed)}.`, added.length && `Added since it ran: ${called(added)}.`].filter(Boolean);
    return [...why, why.length && 'Run it again.', gone.length && `Not in the scene: ${called(gone)}. Its clashes stay as they were.`].filter(Boolean).join(' ');
  }
  function renderList(c = checks.shown) {
    const list = listed(c), el = $('#cl-list'), at = root.querySelector('.f-body').scrollTop;
    groups = grouped(list, by, (k) => v.byKey.get(k));
    // (the one looked at may be in another group now: another status)
    if (now && !groups.some((g) => g.key === now.g && g.items.includes(now.x))) open.add(now.g = groupOf(now.x));
    if (anew) for (const s of [open, more, had]) s.clear();
    anew = false;
    if (groups.length === 1 || list.length <= SHORT) for (const g of groups) if (!had.has(g.key)) open.add(g.key);
    for (const g of groups) had.add(g.key);
    el.innerHTML = groups.map((g, i) => `<section class="cl-g" data-g="${i}"><button type="button" class="cl-gh" aria-expanded="${open.has(g.key)}"><span class="nm">${esc(g.label)}</span><span class="n">${g.items.length.toLocaleString()}</span></button>${open.has(g.key) ? rowsOf(g, c) : ''}</section>`).join('')
      || (c.items.length ? `<p class="note">${c.kind === 'distance' && c.items.some((x) => on.has(x.status)) ? 'None listed: Overlap, Touch and Gap above say which are.' : 'None with these statuses.'}</p>` : c.run ? '<p class="note">No clash.</p>' : '');
    root.querySelector('.f-body').scrollTop = at;
  }
  function rowsOf(g, c) {
    const most = more.get(g.key) ?? ROWS, rows = g.items.slice(0, most), at = now ? g.items.indexOf(now.x) : -1;
    if (at >= most) rows.push(g.items[at]);
    const cat = by === 'categories' && g.items[0].names;
    return `<div class="cl-gacts"><button type="button" class="link" data-ga="accept">Accept all</button>${cat ? '<button type="button" class="link" data-ga="skip" title="These two categories are not checked against each other any more">Leave out of the check</button>' : ''}</div><ol>${rows.map((x) => row(x, c, g)).join('')}</ol>` +
      (g.items.length > most ? `<button type="button" class="link" data-ga="more">Show ${Math.min(ROWS, g.items.length - most)} more of ${(g.items.length - most).toLocaleString()}</button>` : '');
  }
  function row(x, c, g) {
    const here = now?.x === x && now.g === g.key, n = c.items.indexOf(x);
    const one = (k) => { const e = v.byKey.get(x[k]); return `<div class="cl-elr"><button type="button" class="cl-el" data-el="${k}"${e ? ' title="Select it: its properties"' : ' disabled title="Not in the scene"'}><i class="cl-sw ${k}"></i><span class="nm">${esc(x.names[k].name)}</span><code>${esc(e?.d.id ?? '')}</code></button><button type="button" class="link" data-out="${k}" aria-expanded="${asking === k}" title="Leave it out of the check, against everything">Leave out</button></div>${asking === k ? outHtml(x, k, c) : ''}`; };
    return `<li data-n="${n}"${here ? ' aria-current="true"' : ''}><button type="button" class="cl-go"><i class="cl-dot ${x.status}" title="${STATUS_LABELS[x.status]}"></i><span class="nm">${esc(x.names.a.name)}</span><span>×</span><span class="nm">${esc(x.names.b.name)}</span><span class="v">${esc(valueText(x, c.kind))}</span></button>` +
      (here ? `<div class="cl-more">${one('a')}${one('b')}<div class="ctl-row"><select class="field" data-set aria-label="Status">${STATUSES.map((s) => `<option value="${s}"${s === x.status ? ' selected' : ''}>${STATUS_LABELS[s]}</option>`).join('')}</select><button type="button" class="ghost" data-step="-1" title="The one before (↑)" aria-label="The one before">↑</button><button type="button" class="ghost" data-step="1" title="The next one (↓)" aria-label="The next one">↓</button></div>
        <input class="field" data-note placeholder="Note" aria-label="Note" autocomplete="off" value="${esc(x.note)}"></div>` : x.note ? `<p class="cl-nt">${esc(x.note)}</p>` : '') + '</li>';
  }
  /** What of it to leave out: every Element of its type, or itself. */
  function outHtml(x, k, c) {
    const e = v.byKey.get(x[k]), type = e ? e.d.type ?? '' : typeOf(x.names[k]), n = type && new Set([...members(c.a), ...members(c.b)].filter((e) => e.d.type === type)).size;
    return `<div class="cl-outs" role="group" aria-label="Leave out of the check">${type ? `<button type="button" class="ghost" data-outof="type" data-t="${esc(type)}">All “${esc(type)}” (${n.toLocaleString()})</button>` : ''}<button type="button" class="ghost" data-outof="element">Only this one</button></div>`;
  }
  const itemAt = (el) => checks.shown?.items[Number(el.closest('li[data-n]')?.dataset.n)];
  /** The Clash d further on in the order listed, looked at; its group is opened. */
  function step(d) {
    const list = groups.flatMap((g) => g.items.map((x) => ({ x, g: g.key }))), at = list.findIndex((p) => p.x === now?.x && p.g === now.g), next = list[at < 0 ? 0 : at + d];
    if (next) show(next.x, { open: true, group: next.g });
  }

  $('#cl-close').addEventListener('click', () => { leave(); v.card(false); });
  $('#cl-new').addEventListener('click', () => ask());
  $('#cl-edit').addEventListener('click', () => ask(checks.shown));
  $('#cl-run').addEventListener('click', () => run(checks.shown));
  $('#cl-pick').addEventListener('change', (ev) => { leave(); checks.current = ev.target.value; anew = true; note(''); render(); });
  $('#cl-by').addEventListener('change', (ev) => { by = ev.target.value; anew = true; if (now) now.g = groupOf(now.x); render(); if (now) { open.add(now.g); renderList(); } });
  $('#cl-del').addEventListener('click', () => { leave(); done(checks.remove(checks.current).step); });
  $('#cl-xlsx').addEventListener('click', toExcel);
  $('#cl-status').addEventListener('click', (ev) => {
    const s = ev.target.closest('button[data-st]')?.dataset.st;
    if (!s) return;
    if (!on.delete(s)) on.add(s);
    render();
    $(`#cl-status [data-st="${s}"]`)?.focus();
  });
  $('#cl-near').addEventListener('click', (ev) => {
    const k = ev.target.closest('button[data-near]')?.dataset.near;
    if (!k) return;
    if (!near.delete(k)) near.add(k);
    render();
    $(`#cl-near [data-near="${k}"]`)?.focus();
  });
  $('#cl-list').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    const g = groups[Number(b.closest('.cl-g')?.dataset.g)], c = checks.shown;
    if (b.matches('.cl-gh')) { if (!open.delete(g.key)) open.add(g.key); renderList(); $(`.cl-g[data-g="${groups.indexOf(groups.find((y) => y.key === g.key))}"] .cl-gh`)?.focus({ preventScroll: true }); } else if (b.dataset.ga === 'more') { more.set(g.key, (more.get(g.key) ?? ROWS) + ROWS); renderList(); } else if (b.dataset.ga === 'accept') done(checks.set(c.id, g.items, { status: 'accepted' }).step); else if (b.dataset.ga === 'skip') {
      const { a, b: d } = g.items[0].names;
      if (now && g.items.includes(now.x)) leave();
      done(checks.leaveOut(c.id, { pair: [a.category, d.category] }).step);
    } else if (b.dataset.out) {
      asking = asking === b.dataset.out ? null : b.dataset.out;
      renderList();
      $(`#cl-list ${asking ? '[data-outof]' : `[data-out="${b.dataset.out}"]`}`)?.focus({ preventScroll: true });
    } else if (b.dataset.outof) {
      const x = itemAt(b), k = asking;
      nameNow(c);
      leave();
      done(checks.leaveOut(c.id, b.dataset.outof === 'type' ? { type: b.dataset.t } : { key: x[k], category: x.names[k].category, name: x.names[k].name }).step);
      $('#cl-list button')?.focus({ preventScroll: true });
    } else if (b.matches('.cl-go')) { const x = itemAt(b); if (now?.x === x && now.g === g.key) leave(); else show(x, { focus: true, group: g.key }); } else if (b.dataset.step) step(Number(b.dataset.step)); else if (b.dataset.el) { const e = v.byKey.get(itemAt(b)[b.dataset.el]); if (e) v.select(e); }
  });
  let entered = false;   // a note ended with Enter
  $('#cl-list').addEventListener('change', (ev) => {
    const t = ev.target, x = itemAt(t);
    if (!x) return;
    if (t.matches('[data-set]')) {
      const keys = t.matches(':focus-visible');
      done(checks.set(checks.current, [x], { status: t.value }).step);
      // chosen with the mouse: the arrow keys go on to the next clash; with the keys: on to the next status
      $(`#cl-list li[aria-current] ${keys ? '[data-set]' : '.cl-go'}`)?.focus({ preventScroll: true });
    } else if (t.matches('[data-note]')) {
      // left by a click on something else: nothing may move under it, or the click is lost
      done(checks.set(checks.current, [x], { note: t.value.trim() }).step, entered ? undefined : '', false);
    }
  });
  $('#cl-list').addEventListener('keydown', (ev) => {
    if (ev.target.closest('input, select')) {
      if (ev.key === 'Enter') { entered = true; ev.target.blur(); entered = false; }
      return;
    }
    if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && now) { ev.preventDefault(); step(ev.key === 'ArrowDown' ? 1 : -1); }
  });

  // ---------- a change, and Undo ----------
  /** A change made: a step of Undo, told with `say`. draw: the card drawn again. */
  function done(s, say = `${s?.text}.`, draw = true) {
    if (!s) return;
    steps.add(s);
    v.step(s);
    v.changed();
    if (say) note(say, { label: 'Undo', run: () => { v.dropStep(s); undo(s); } });
    if (draw) render();
  }
  function undo(s) {
    if (!steps.has(s)) return false;
    s.undo();
    v.changed();
    if (now && !checks.get(now.id)?.items.includes(now.x)) leave();
    form = null;
    note(`Undone: ${s.text}.`);
    render();
    return true;
  }

  // ---------- one looked at ----------
  const material = new LineMaterial({ color: LINE, linewidth: 2.5, depthTest: false, transparent: true });
  const label = document.createElement('div');
  label.className = 'cl-mark';
  label.hidden = true;
  v.marks.appendChild(label);
  let lines = null;
  const spot = new THREE.Vector3(), ndc = new THREE.Vector3();
  const groupOf = (x) => grouped([x], by, (k) => v.byKey.get(k))[0].key;
  function undraw() {
    if (lines) { v.overlay.remove(lines); lines.geometry.dispose(); lines = null; }
    label.hidden = true;
  }

  /** What the label at a Clash says. */
  function labelOf(x) {
    if (x.value == null || x.crosses) return 'They cross';
    if (x.through) return `Right through, ${clashLength(x.value)}`;
    const { kind } = checks.shown, how = kind === 'distance' ? nearness(x) : '';
    return how === 'touch' ? 'They touch' : `${clashLength(Math.abs(x.value))} ${KIND[how === 'overlap' ? how : kind].is}`;
  }

  /** Shows a Clash of the check listed in the model. fly: the camera goes there; group: the one of the list it is looked at in, opened with `open`. */
  function show(x, { fly = true, open: expand = false, focus: keys = expand, group = groupOf(x) } = {}) {
    const c = checks.shown, a = v.byKey.get(x.a), b = v.byKey.get(x.b);
    undraw();
    if (now?.x !== x) asking = null;
    now = { id: c.id, x, g: group };
    if (expand) open.add(group);
    note(a && b ? '' : `${[!a && x.names.a.name, !b && x.names.b.name].filter(Boolean).join(' and ')}: not in the scene.`);
    apart = v.unexplode() || apart;
    // the bigger one see-through, so what is in it shows
    const size = (e) => { const s = e.box0.getSize(new THREE.Vector3()); return s.x * s.y * s.z; };
    const through = a && b && size(a) > size(b) ? a : b, focus = new Map();
    if (a) focus.set(a, { colour: CLASH_COLOURS.a, alpha: a === through && b ? THROUGH : 1 });
    if (b) focus.set(b, { colour: CLASH_COLOURS.b, alpha: b === through && a ? THROUGH : 1 });
    v.look.setFocus(focus);
    v.unselect();
    v.apply();
    if (a && b) {
      const at = x.from ? [...x.from, ...x.to] : crossLines(makeBody(meshesOf(a)), makeBody(meshesOf(b)));
      if (at.length) {
        // from the first point, for float32's sake
        const o = at.slice(0, 3);
        lines = new LineSegments2(new LineSegmentsGeometry().setPositions(at.map((q, i) => q - o[i % 3])), material);
        lines.position.fromArray(o);
        lines.renderOrder = 11;
        v.overlay.add(lines);
      }
    }
    spot.fromArray(x.at);
    label.textContent = labelOf(x);
    if (fly) goTo(a, b, x);
    render();
    const li = $('#cl-list li[aria-current]');
    li?.scrollIntoView({ block: 'nearest' });
    if (keys) li?.querySelector('.cl-go').focus({ preventScroll: true });
    v.invalidate(2);
  }
  /** The camera to where the two are in each other: near enough to see it, far enough to know where it is. */
  function goTo(a, b, x) {
    const box = new THREE.Box3().setFromPoints([spot, ...(x.from ? [new THREE.Vector3(...x.from), new THREE.Vector3(...x.to)] : [])]);
    if (a && b && !x.from) { const both = a.box0.clone().intersect(b.box0); if (!both.isEmpty()) box.union(both); }
    const r = THREE.MathUtils.clamp(box.getSize(ndc).length() / 2, 0.6, 6) * 1.6, { camera, controls } = v;
    // in the middle of what no card covers, and as big as that allows
    const free = v.free(), up = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), side = up * camera.aspect;
    const dist = r / Math.sin(Math.atan(Math.min(up * free.h, side * free.w)));
    const dir = camera.position.clone().sub(controls.target);
    if (dir.lengthSq() < 1e-6) dir.set(-0.9, 0.75, 1.1);
    dir.normalize();
    const right = new THREE.Vector3(0, 1, 0).cross(dir).normalize(), above = dir.clone().cross(right);
    const target = spot.clone().addScaledVector(right, -free.x * side * dist).addScaledVector(above, -free.y * up * dist);
    v.fly(target.clone().addScaledVector(dir, dist), target);
  }
  /** The Clash no longer looked at: the scene as it was, exploded again if it was. False when none was. */
  function leave({ draw = true } = {}) {
    if (!now) return false;
    now = asking = null;
    undraw();
    v.look.setFocus(null);
    if (draw) { asItWas(); render(); v.invalidate(2); }
    return true;
  }
  function asItWas() {
    v.apply();
    if (apart) v.explode(apart);
    apart = 0;
  }
  /** The label put where its point is drawn now; each frame. */
  function place(w, h) {
    material.resolution.set(w, h);
    if (!now) return;
    ndc.copy(spot).project(v.camera);
    label.hidden = !(ndc.z < 1 && Math.abs(ndc.x) <= 1.05 && Math.abs(ndc.y) <= 1.05);
    if (!label.hidden) label.style.transform = `translate(${Math.round(((ndc.x + 1) / 2) * w)}px, ${Math.round(((1 - ndc.y) / 2) * h)}px) translate(12px, -50%)`;
  }

  // ---------- Excel ----------
  function toExcel() {
    const c = checks.shown, head = (t, right = false) => ({ v: t, style: 'head', ...(right ? { align: 'right' } : {}) });
    const mm = U.unitOf('length') === 'm', unit = mm ? 'mm' : U.unitOf('length'), places = mm ? 0 : U.units.length.decimals;
    const name = checkName(c, files()), fileOf = files(), e = (k) => v.byKey.get(k), list = [...new Set(groups.flatMap((g) => g.items))];
    const cells = (k, n) => { const x = e(k); return [n.category, n.name, x?.d.id == null ? '' : String(x.d.id), x?.d.level ?? '', fileOf.get(fileOfKey(k)) ?? '']; };
    const rows = [
      [{ v: `Clashes – ${name}`, style: 'title' }],
      [{ v: `${KIND[c.kind].ask} ${clashLength(c.limit)} · ${plural(list.length, 'clash', 'clashes')} · run ${c.run ? new Date(c.run.at).toLocaleString() : ''}${leftText(c) && ` · ${leftText(c)}`}`, style: 'muted' }], [],
      ['No.', 'Status', 'A: category', 'A: name', 'A: ID', 'A: level', 'A: file', 'B: category', 'B: name', 'B: ID', 'B: level', 'B: file'].map((t) => head(t)).concat([`${KIND[c.kind].label} (${unit})`, 'X (m)', 'Y (m)', 'Z (m)'].map((t) => head(t, true)), ['Right through', 'Note', 'Found first'].map((t) => head(t))),
      ...list.map((x, i) => [{ v: i + 1, places: 0 }, STATUS_LABELS[x.status], ...cells(x.a, x.names.a), ...cells(x.b, x.names.b),
        x.value == null ? '' : { v: Math.round((mm ? x.value * 1000 : U.inUnit('length', x.value)) * 1e4) / 1e4, places }, ...v.survey(x.at).map((q) => ({ v: Math.round(q * 1e4) / 1e4, places: 3 })), x.through ? 'yes' : '', x.note, x.since.slice(0, 10)]),
    ];
    const widths = [6, 10, 18, 34, 12, 16, 22, 18, 34, 12, 16, 22, 14, 14, 14, 11, 13, 30, 12];
    v.saveFile(new Blob([xlsx({ name: 'Clashes', rows, widths, freeze: 4 })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${v.fileBase()}_clashes.xlsx`);
  }

  function savedClash(s) {
    const c = s && checks.get(s.check), x = c?.items.find((y) => y.a === s.a && y.b === s.b);
    return x ? { c, x } : null;
  }

  render();
  return {
    checks,
    /** The card opened: with no check yet, on the form for one. Closed for another card, the Clash looked at stays: it can be measured, cut. */
    opened(isOpen) {
      if (!isOpen) return;
      if (form?.fresh) form = blank();   // nothing chosen in it yet: the filter may be another now
      render();
    },
    /** Files came, went or moved: a run under way is of what was, and so is the Clash looked at. */
    refresh() {
      running?.abort.abort();
      if (leave({ draw: false })) queueMicrotask(asItWas);
      form = null;
      render();
    },
    /** The units changed. */
    redraw() { render(); if (now) label.textContent = labelOf(now.x); },
    /** Where the Clash looked at is, which the view then turns about; null when none is. */
    get at() { return now ? spot : null; },
    /** Exploded by hand: where a Clash is as built is not where its Elements are now. */
    exploded() { apart = 0; leave(); },
    leave, place, undo,
    save: () => checks.save(),
    /** The Clash looked at, as a View keeps it (viewstate.js): { check, a, b }, or null. */
    looked: {
      get: () => now && { check: now.id, a: now.x.a, b: now.x.b },
      /** Before the scene is drawn: the check shown, or the look at a Clash ended. True when it is another. */
      set(saved) {
        const found = savedClash(saved);
        apart = 0;   // (the View says how far it is exploded)
        if (!found) return leave({ draw: false });
        checks.current = found.c.id;
        return true;
      },
      show(saved) {
        const found = savedClash(saved);
        if (found) { v.card(true); show(found.x, { fly: false, open: true, focus: false }); }
      },
    },
    /** For the tests. */
    hook: () => ({
      form: form && JSON.parse(JSON.stringify(form)), running: !!running, current: checks.current, looked: now ? { a: now.x.a, b: now.x.b } : null,
      note: $('#cl-note').textContent, label: label.hidden ? null : label.textContent, lines: lines ? lines.geometry.instanceCount : 0,
      checks: checks.list.map((c) => ({ id: c.id, name: checkName(c, files()), kind: c.kind, limit: c.limit, out: c.out, aside: c.aside.length, run: !!c.run, counts: checks.counts(c), items: c.items.map((x) => ({ a: x.a, b: x.b, value: x.value, at: x.at, status: x.status, note: x.note })) })),
    }),
  };
}
