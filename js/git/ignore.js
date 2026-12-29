// .gitignore rules: later rules win, ! brings a file back, a trailing / means folders only.
export function parseIgnore(text, base = '') {
  const rules = [];
  text.split('\n').forEach((raw, i) => {
    let p = raw.replace(/\r$/, '').replace(/(?<!\\) +$/, '');
    if (!p || p.startsWith('#')) return;
    const neg = p.startsWith('!'); if (neg) p = p.slice(1);
    const dirOnly = p.endsWith('/'); if (dirOnly) p = p.slice(0, -1);
    const anchored = p.includes('/'); p = p.replace(/^\//, '');
    let re = '';
    for (let j = 0; j < p.length; j++) {
      const c = p[j];
      if (c === '*' && p[j + 1] === '*') { if (p[j + 2] === '/') { re += '(?:.*/)?'; j += 2; } else { re += '.*'; j++; } } else if (c === '*') re += '[^/]*';
      else if (c === '?') re += '[^/]';
      else if (c === '[') { const e = p.indexOf(']', j); if (e < 0) re += '\\['; else { re += '[' + p.slice(j + 1, e).replace(/^!/, '^') + ']'; j = e; } } else if (c === '\\') re += '\\' + (p[++j] ?? '\\');
      else re += c.replace(/[.+^${}()|\]]/g, '\\$&');
    }
    rules.push({ re: new RegExp('^' + (anchored ? '' : '(?:.*/)?') + re + '$'), neg, dirOnly, base, raw: raw.trim(), line: i + 1 });
  });
  return rules;
}
/** The rule that decides this path, or null. */
export function matchIgnore(rules, path, isDir) {
  let hit = null;
  for (const r of rules) {
    if (r.dirOnly && !isDir) continue;
    if (r.base && !path.startsWith(r.base + '/')) continue;
    if (r.re.test(r.base ? path.slice(r.base.length + 1) : path)) hit = r;
  }
  return hit;
}
