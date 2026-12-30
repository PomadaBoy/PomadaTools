// What an Element or a Part amounts to beside its volume (CONTEXT.md: Area value, Surface, Mass,
// Density): the area its File gives, the outside of its shape (outside.js, kept as d.surface_m2),
// and its mass: the one given, else its volume by the density of its material. A density is
// guessed from the material's name until one is set in Settings; those set are kept in this
// browser for every page, and Save file writes the ones of the materials in the scene:
//
//   <script id="pb-densities" type="application/json">{ version: 1, values: { "<material>": kg per m³ }, on: false }</script>
//
// on: false: the switch in Settings is off, and a mass is only what a File gives; left out while it is on.
// A page's own win over the browser's, so a saved file weighs the same for everyone. Pure.
import { fold, parseNumber, plural } from './text.js';
import { toSI } from './units.js';

/** What an Element without a material is called in the list of densities. */
export const NO_MATERIAL = '(no material)';
/** The fields every Element may have (filter.js FIELDS), and the unit their numbers are in. */
export const AREA_FIELD = 'Area (m²)', SURFACE_FIELD = 'Surface (m²)', MASS_FIELD = 'Mass (kg)';

const finite = (x) => typeof x === 'number' && Number.isFinite(x);
/** A name in small letters without its accents: "Čelik S355" -> "celik s355". */
const plain = (name) => fold(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'dj');

// ---------- a number a File, or an own parameter, gives ----------
// by the last part of an IFC name ("BaseQuantities.NetArea"), the one that says most first
const AREA_NAMES = ['area', 'netarea', 'netsidearea', 'grossarea', 'grosssidearea', 'netfloorarea', 'grossfloorarea', 'totalarea', 'projectedarea', 'povrsina', 'flache'];
const MASS_NAMES = ['mass', 'weight', 'netmass', 'netweight', 'grossmass', 'grossweight', 'totalmass', 'totalweight', 'masa', 'tezina', 'masse', 'gewicht'];
const ranks = { area: new Map(), weight: new Map() };
function rankOf(kind, name) {
  let r = ranks[kind].get(name);
  if (r === undefined) {
    r = (kind === 'area' ? AREA_NAMES : MASS_NAMES).indexOf(plain(name.slice(name.lastIndexOf('.') + 1)).replace(/[^a-z]/g, ''));
    ranks[kind].set(name, r);
  }
  return r;
}
/** The number of a kind written in texts under the name that says most, in SI: { name, si }, or null. */
function written(kind, texts, numbers) {
  let best = null;
  for (const name in texts ?? {}) {
    const rank = rankOf(kind, name);
    if (rank < 0 || (best && rank >= best.rank)) continue;
    const text = String(texts[name] ?? ''), unit = text.replace(/^[\s\d.,'’+\-−]+/, '').trim();
    const r = toSI(finite(numbers?.[name]) ? numbers[name] : parseNumber(text), unit);
    if (r?.kind === kind && r.si > 0) best = { rank, name, si: r.si };
  }
  return best && { name: best.name, si: best.si };
}
const fromFile = new WeakMap();   // an Element's data -> { area, weight }: what a File says does not change
function given(kind, d) {
  const own = written(kind, d.own, d.ownNumbers);
  if (own) return own;
  if (!fromFile.has(d)) fromFile.set(d, {});
  const known = fromFile.get(d);
  if (known[kind] === undefined) known[kind] = written(kind, d.params, d.paramNumbers) ?? written(kind, d.typeParams, d.typeParamNumbers);
  return known[kind];
}

/** The area given for an Element, m²: Revit's Area, an IFC's NetArea or the like; null for none, as beams and columns have. */
export const areaOf = (d) => given('area', d)?.si ?? null;

/**
 * The materials an Element is made of: those its File gives a volume of (d.materialVolumes, a Revit
 * export's: the layers inside too), else those its faces are drawn in; [NO_MATERIAL] for none.
 */
export function materialsOf(d) {
  const names = Object.keys(d.materialVolumes ?? {});
  return names.length ? names : d.materials?.length ? d.materials : [NO_MATERIAL];
}
/** How much of an Element is of each material, 0 to 1 by name, as its File says; null when it doesn't. */
export function mixGiven(d) {
  const each = Object.entries(d.materialVolumes ?? {}), all = each.reduce((n, [, v]) => n + v, 0);
  return all > 0 ? Object.fromEntries(each.map(([name, v]) => [name, v / all])) : null;
}

/**
 * An Element's mass: { kg, given: the parameter it is from } or { kg, density }; null when it
 * can't be told: no volume, a material without a density, several in one shape (d.mix, the share
 * of each in it, is null) that weigh differently, or the densities are off (densitiesOn).
 */
export function massOf(d) {
  const said = given('weight', d);
  if (said) return { kg: said.si, given: said.name };
  if (!(d.volume_m3 > 0) || !densitiesOn()) return null;
  const names = materialsOf(d), each = names.map(densityOf);
  if (each.includes(null)) return null;
  let density = each[0];
  if (each.some((x) => x !== density)) {
    const mix = mixGiven(d) ?? d.mix;
    if (!mix || !names.every((n) => mix[n] > 0)) return null;
    density = names.reduce((n, name, i) => n + mix[name] * each[i], 0);
  }
  return { kg: d.volume_m3 * density, density };
}

/**
 * Why Elements with a volume have no mass (ds: their data): { off: how many as the densities are off,
 * materials: the names of those without a density, in order (none while they are off) }.
 */
export function massGap(ds) {
  const on = densitiesOn(), names = new Set();
  let off = 0;
  for (const d of ds) {
    if (!(d.volume_m3 > 0) || given('weight', d)) continue;
    if (!on) off++;
    else for (const n of materialsOf(d)) if (densityOf(n) == null) names.add(n);
  }
  return { off, materials: [...names].sort((a, b) => a.localeCompare(b)) };
}
/** What is said where a mass is missing because the densities are off. */
export const DENSITIES_OFF = 'densities are off';
/** After "3 without" or "3 have none": ": densities are off", or ", 1 as densities are off" when only 1 of the n is missing by it; '' for none. */
export const offWord = (n, off) => (!off ? '' : off === n ? `: ${DENSITIES_OFF}` : `, ${off} as ${DENSITIES_OFF}`);
/** "Mass is not complete: 3 materials have no density"; '' when none is without. */
export const massWarning = ({ materials }) => (materials.length ? `Mass is not complete: ${plural(materials.length, 'material')} ${materials.length === 1 ? 'has' : 'have'} no density` : '');

// ---------- densities ----------
// kg/m³ by what a material's name has in it (plain); the first that fits
const GUESSES = [
  [/asphalt|asfalt/, 2400],
  [/water ?proof|damp.?proof|hidro ?izol|bitum|membran|abdicht/, 1100],
  [/insul|izolac|\bxps\b|\beps\b|stiropor|styro|mineral ?wool|kamena vuna|staklena vuna|dammung/, 40],
  [/aerated|\baac\b|gas ?beton|poro ?beton|porenbeton|ytong|siporex/, 600],
  [/masonry|brick|opeka|cigla|ziegel|mauerwerk/, 1800],
  [/rebar|reinforc(?:ement|ing)|armatur|\bb ?500|\bbst ?500/, 7850],
  [/concrete|beton|\bc ?\d{2}\/\d{2}\b|\bmb ?\d{2}\b/, 2500],
  [/alumin/, 2700], [/copper|bakar|kupfer/, 8900], [/\bzinc|\bcink|\bzink/, 7200],
  [/steel|celik|stahl|\bs ?(?:235|275|355|420|460)\b|\biron\b|gvozdj|metal/, 7850],
  [/glass|glaz|staklo|\bglas\b/, 2500],
  [/\boak\b|hrast|beech|bukva|\beiche/, 700],
  [/wood|timber|drvo|drven|\bpine\b|spruce|smrca|smreka|holz|\bosb\b|\bgl ?\d{2}/, 500],
  [/gyps|gips|drywall|plasterboard/, 900],
  [/screed|estrih|estrich|mortar|malter|plaster|zbuka/, 2000],
  [/ceram|keram|\btiles?\b|\bcrep\b|crijep|plocic/, 2000],
  [/stone|kamen|granit|marble|mermer/, 2600],
  [/gravel|sljun|tucanik|kulir|\bsand\b|pesak|pijesak|\bsoil\b|\bearth\b|zemlja|nasip|\btlo\b/, 1800],
  [/\bpvc\b/, 1400], [/hdpe|polyethyl|polietil|plastic|plastik/, 950],
];
/** The density a material's name suggests, kg/m³; null when it says nothing. */
export function guessDensity(name) {
  const n = plain(name);
  return GUESSES.find(([re]) => re.test(n))?.[1] ?? null;
}

const STORE = 'rte-densities', SWITCH = 'rte-densities-on';
let mineOn = true, pagesOn = null;   // the switch: in this browser, and as the page was saved (null: it was not)
/** Whether a mass is worked out from densities (Settings). */
export const densitiesOn = () => pagesOn ?? mineOn;
/** Switches that on or off; the densities typed stay. Whether anything changed. */
export function setDensitiesOn(on) {
  const was = densitiesOn();
  pagesOn = null;
  mineOn = !!on;
  return was !== mineOn;
}
const mine = new Map(), pages = new Map();   // material (any case) -> [its name, kg/m³]: set in this browser, and those the page came with
/** A material's density, kg/m³, set or guessed; null for none. */
export const densityOf = (name) => (pages.get(fold(name)) ?? mine.get(fold(name)))?.[1] ?? guessDensity(name);
/** Whether a material's density is one that was set. */
export const isSet = (name) => pages.has(fold(name)) || mine.has(fold(name));
/** The most a density can be, kg/m³, and whether x is one. */
export const MOST_DENSE = 30000;
export const isDensity = (x) => finite(x) && x >= 0 && x <= MOST_DENSE;

/** Sets a material's density; null: the guess again. Whether anything changed. */
export function setDensity(name, value) {
  const was = densityOf(name), had = isSet(name);
  if (value != null && !isDensity(value)) return false;
  pages.delete(fold(name));
  if (value == null) mine.delete(fold(name)); else mine.set(fold(name), [name, value]);
  return was !== densityOf(name) || had !== isSet(name);
}

function read(into, values) {
  if (values && typeof values === 'object') for (const [name, v] of Object.entries(values)) if (isDensity(v)) into.set(fold(name), [name, v]);
}
/**
 * Those kept in this browser, and the ones the page was saved with (its block, or null), taken; the switch too.
 * savedPage: the page was written by Save file. Its switch counts then, on when it says nothing, as in those saved before there was one.
 */
export function loadDensities(saved = null, storage = globalThis.localStorage, savedPage = !!saved) {
  mine.clear();
  pages.clear();
  mineOn = true;
  try { mineOn = storage?.getItem(SWITCH) !== 'off'; } catch { /* storage blocked */ }
  pagesOn = savedPage ? saved?.on !== false : null;
  try { read(mine, JSON.parse(storage?.getItem(STORE) ?? 'null')); } catch { /* storage blocked, or not JSON */ }
  read(pages, saved?.values);
}
/** Those set here, kept in this browser. */
export function keepDensities(storage = globalThis.localStorage) {
  try { storage?.setItem(STORE, JSON.stringify(Object.fromEntries(mine.values()))); } catch { /* private window */ }
}
/** The switch, kept in this browser: only when it was used, another tab may have changed it since. */
export function keepSwitch(storage = globalThis.localStorage) {
  try { storage?.setItem(SWITCH, mineOn ? 'on' : 'off'); } catch { /* private window */ }
}
/** Save file's block: the density of each of these materials that has one, once one of them was set (the guesses are in the page), and the switch when it is off; else null. */
export function saveDensities(names) {
  const set = names.some(isSet), on = densitiesOn();
  if (!set && on) return null;
  const values = set ? Object.fromEntries(names.map((n) => [n, densityOf(n)]).filter(([, v]) => v != null)) : {};
  return { version: 1, values, ...(on ? {} : { on: false }) };
}
