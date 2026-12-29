// The part of semantic versioning that package.json ranges use: ^ ~ >= > <= < = x * and ||.
export const parseVersion = (v) => { const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([\w.]+))?$/.exec(String(v).trim()); return m ? { n: [+m[1], +m[2], +m[3]], pre: m[4] ?? '' } : null; };
export function compare(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] - y.n[i];
  return x.pre === y.pre ? 0 : !x.pre ? 1 : !y.pre ? -1 : x.pre < y.pre ? -1 : 1;
}
const inRange = (v, lo, hi) => compare(v, lo) >= 0 && (!hi || compare(v, hi) < 0);
function one(v, r) {
  const m = /^(\^|~|>=|<=|>|<|=)?\s*v?(\d+|x|\*)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?(-[\w.]+)?$/.exec(r);
  if (!m) return false;
  const num = (s) => (s === undefined || s === 'x' || s === '*' ? null : +s), [a, b, c] = [num(m[2]), num(m[3]), num(m[4])], op = m[1] ?? '', lo = `${a ?? 0}.${b ?? 0}.${c ?? 0}${m[5] ?? ''}`;
  if (a === null) return true;
  if (op === '^') return inRange(v, lo, a > 0 || b === null ? `${a + 1}.0.0` : b > 0 || c === null ? `0.${b + 1}.0` : `0.0.${c + 1}`);
  if (op === '~') return inRange(v, lo, b === null ? `${a + 1}.0.0` : `${a}.${b + 1}.0`);
  if (op === '>=') return compare(v, lo) >= 0; if (op === '>') return compare(v, lo) > 0;
  if (op === '<') return compare(v, lo) < 0; if (op === '<=') return compare(v, lo) <= 0;
  return b === null ? inRange(v, lo, `${a + 1}.0.0`) : c === null ? inRange(v, lo, `${a}.${b + 1}.0`) : compare(v, lo) === 0;
}
export function satisfies(v, range) {
  if (!range || range === '*' || range === 'latest') return !parseVersion(v)?.pre;
  if (parseVersion(v)?.pre && !range.includes('-')) return false;
  return range.split('||').some((alt) => alt.trim().replace(/([<>=^~])\s+/g, '$1').split(/\s+/).every((r) => one(v, r)));
}
export const validRange = (r) => ['*', 'latest', ''].includes(r) || r.split('||').every((alt) => alt.trim().replace(/([<>=^~])\s+/g, '$1').split(/\s+/).every((p) => /^(\^|~|>=|<=|>|<|=)?v?(\d+|x|\*)(\.(\d+|x|\*)){0,2}(-[\w.]+)?$/.test(p)));
export const best = (versions, range) => versions.filter((v) => satisfies(v, range)).sort(compare).at(-1) ?? null;
