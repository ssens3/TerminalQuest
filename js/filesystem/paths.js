// Internally every path is POSIX style (/home/learner/app). Windows profiles translate at the edges.
export const WIN_HOME = 'C:\\Users';

export function normalize(p) {
  const out = [];
  for (const part of p.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return '/' + out.join('/');
}
export const join = (...parts) => normalize(parts.join('/'));
export const resolve = (cwd, p) => normalize(p.startsWith('/') ? p : cwd + '/' + p);
export const dirname = (p) => normalize(p + '/..');
export const basename = (p) => (p.replace(/\/+$/, '').split('/').pop() || '/');
export const extname = (p) => { const m = /[^/.](\.[^./]+)$/.exec(p); return m ? m[1] : ''; };
export const isInside = (p, dir) => p === dir || p.startsWith(dir === '/' ? '/' : dir + '/');
export function relative(from, to) {
  const a = normalize(from).split('/').filter(Boolean), b = normalize(to).split('/').filter(Boolean);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/') || '.';
}

/** C:\Users\learner\app → /home/learner/app */
export function fromWindows(p) {
  let s = p.replace(/\\/g, '/');
  const drive = /^([a-zA-Z]):/.exec(s);
  if (drive) s = s.slice(2) || '/';
  if (s.startsWith('/')) s = s.replace(/^\/users(?=\/|$)/i, '/home');
  return s;
}
/** /home/learner/app → C:\Users\learner\app */
export function toWindows(p) {
  const s = p.replace(/^\/home(?=\/|$)/, '/Users').replace(/\//g, '\\');
  return 'C:' + s;
}
