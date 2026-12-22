// Small words shared by the modules: names compared, and things counted. Pure.

/** A name to compare: any case, no spaces around it. */
export const fold = (s) => String(s ?? '').trim().toLocaleLowerCase();
/** "1 element", "3 elements"; many: a plural of its own ("clashes"). */
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
