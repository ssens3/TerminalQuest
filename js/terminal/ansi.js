// Real programs colour their output with escape codes and stop doing so when piped. We do the same.
const codes = { bold: 1, dim: 2, red: 31, green: 32, yellow: 33, blue: 34, magenta: 35, cyan: 36, gray: 90, brightGreen: 92, brightCyan: 96, inverse: 7 };
const build = (on) => Object.fromEntries(Object.entries(codes).map(([k, n]) => [k, (s) => (on && s !== '' ? `\x1b[${n}m${s}\x1b[0m` : String(s))]));
export const color = build(true);
export const plain = build(false);
export const strip = (s) => s.replace(/\x1b\[[\d;]*m/g, '');

/** Splits text into [{ text, classes }] for the terminal view. */
export function parseAnsi(s) {
  const out = [], names = Object.fromEntries(Object.entries(codes).map(([k, v]) => [v, 'a-' + k]));
  let cls = [], last = 0;
  for (const m of s.matchAll(/\x1b\[([\d;]*)m/g)) {
    if (m.index > last) out.push({ text: s.slice(last, m.index), cls: cls.join(' ') });
    for (const n of (m[1] || '0').split(';').map(Number)) cls = n === 0 ? [] : names[n] ? [...cls, names[n]] : cls;
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last), cls: cls.join(' ') });
  return out;
}
