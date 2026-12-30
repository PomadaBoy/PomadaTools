// The layouts of the page, as media queries: the CSS (template.html, where build.mjs writes them in for
// @media --phone, --wide, --sideways, --lowwide and --small) and the code ask for the same.
const LOW = 480, NARROW = 715;   // px; from 716 px on a panel and Properties have room beside each other as on a PC

/**
 * A small phone held sideways: wide, not high, and a finger is its pointer. Its layout is the PC's (--wide holds too), with an
 * open panel and Properties sharing what is right of the tools. (Upright phones are narrower than 480 px, also with their
 * keyboard up; tablets and larger phones are wider.)
 */
export const SIDEWAYS = `(min-width: 480px) and (max-width: ${NARROW}px) and (max-height: ${LOW}px) and (pointer: coarse)`;
/** A larger phone held sideways: the PC's layout, with Hide, Isolate and Cut in the details, not in a bubble over them. */
export const LOWWIDE = `(min-width: ${NARROW + 0.02}px) and (max-height: ${LOW}px) and (pointer: coarse)`;
/** Upright phones, and windows as narrow: the tools in a row, Properties a sheet at the bottom. */
export const PHONE = ['(max-width: 479.98px)', ...[`(min-height: ${LOW + 0.02}px)`, '(pointer: fine)', '(pointer: none)'].map((q) => `(max-width: 640px) and ${q}`)].join(', ');
/** All the rest: the tools in a column, panels beside it, Properties on the right. */
export const WIDE = `(min-width: 640.02px), ${SIDEWAYS}`;
/** A phone with little room from side to side, whichever way it is held. */
export const SMALL = `(max-width: 479.98px) and (pointer: coarse), ${SIDEWAYS}`;
