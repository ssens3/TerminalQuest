export const clone = (v) => structuredClone(v);
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const lines = (s) => (s === '' ? [] : s.replace(/\n$/, '').split('\n'));
export const byteLength = (s) => new TextEncoder().encode(s).length;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const two = (n) => String(n).padStart(2, '0');

/** Edit distance, used for "did you mean" suggestions. */
export function distance(a, b) {
  let before = [], prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    before = prev;
    prev = row;
  }
  return prev[b.length];
}
export function closest(word, options, max = 2) {
  let best = null, score = max + 1;
  for (const o of options) {
    const d = distance(word.toLowerCase(), o.toLowerCase());
    if (d < score) { score = d; best = o; }
  }
  return best;
}

/** Splits arguments into flags and positionals. `takes` lists flags that consume the next argument. */
export function parseArgs(argv, { takes = [], bundle = true } = {}) {
  const flags = {}, rest = [];
  let raw = false;
  const add = (k, v) => { flags[k] = k in flags && Array.isArray(flags[k]) ? [...flags[k], v] : k in flags && v !== true ? [flags[k], v].flat() : v; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (raw || a === '-' || !a.startsWith('-')) { rest.push(a); continue; }
    if (a === '--') { raw = true; flags['--'] = rest.length; continue; }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) add(a.slice(2, eq), a.slice(eq + 1));
      else if (takes.includes(a.slice(2)) && i + 1 < argv.length) add(a.slice(2), argv[++i]);
      else add(a.slice(2), true);
      continue;
    }
    if (!bundle || /^-\d+$/.test(a)) { add(a.slice(1), true); continue; }
    for (let j = 1; j < a.length; j++) {
      if (takes.includes(a[j])) {
        const v = a.slice(j + 1) || argv[++i];
        add(a[j], v ?? '');
        break;
      }
      add(a[j], true);
    }
  }
  return { flags, rest };
}
