// Wildcards: * ? [abc]. Used by Bash expansion, Windows commands and Git path patterns.
export const hasGlob = (s) => /[*?[]/.test(s.replace(/\\./g, ''));
export const escapeGlob = (s) => s.replace(/[*?[\]\\]/g, '\\$&');
export const unescapeGlob = (s) => s.replace(/\\(.)/g, '$1');

export function globToRegex(glob, { slash = false, ci = false } = {}) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') re += slash ? '.*' : '[^/]*';
    else if (c === '?') re += slash ? '.' : '[^/]';
    else if (c === '[') {
      const end = glob.indexOf(']', i + 2);
      if (end < 0) { re += '\\['; continue; }
      re += '[' + glob.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\') + ']';
      i = end;
    } else if (c === '\\' && i + 1 < glob.length) re += glob[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$', ci ? 'i' : '');
}

/** Expands a pattern to matching paths, written the way the user wrote them (relative stays relative). */
export function expandGlob(pattern, list, { ci = false } = {}) {
  const abs = pattern.startsWith('/');
  const parts = pattern.split('/').filter((p, i) => p || (i === 0 && !abs));
  let found = [abs ? '/' : ''];
  parts.forEach((part, i) => {
    const last = i === parts.length - 1, next = [];
    for (const base of found) {
      if (!hasGlob(part)) { next.push(base + unescapeGlob(part) + (last ? '' : '/')); continue; }
      const re = globToRegex(part, { ci });
      for (const e of list(base || '.')) {
        if (e.name.startsWith('.') && !part.startsWith('.')) continue;
        if (re.test(e.name) && (last || e.dir)) next.push(base + e.name + (last ? '' : '/'));
      }
    }
    found = next;
  });
  return found.sort((a, b) => (a < b ? -1 : 1));
}
