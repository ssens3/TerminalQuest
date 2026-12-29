// Bash: navigation and files.
import { define } from '../registry.js';
import { FsError } from '../../filesystem/vfs.js';
import { basename, dirname, join, isInside } from '../../filesystem/paths.js';
import { globToRegex } from '../../filesystem/glob.js';
import { parseArgs } from '../../core/util.js';
import { modeString, size, human, lsDate, columns, paint } from './format.js';

const B = ['bash'];
const bad = (ctx, flags, known, usage) => {
  const f = Object.keys(flags).find((k) => k !== '--' && !known.includes(k));
  if (!f) return false;
  ctx.err(`${ctx.name}: ${f.length > 1 ? `unrecognized option '--${f}'` : `invalid option -- '${f}'`}\n${usage ? usage + '\n' : ''}Try '${ctx.name} --help' for more information.\n`);
  return true;
};

export function changeDir(ctx, target) {
  const sh = ctx.shell;
  const full = target === undefined ? ctx.machine.home : ctx.fs.abs(target), node = ctx.world.fs.node(full);
  if (!node) throw new FsError('ENOENT', target);
  if (node.t !== 'd') throw new FsError('ENOTDIR', target);
  if (!ctx.fs.can(node, 'x')) throw new FsError('EACCES', target);
  sh.previous = sh.cwd; sh.cwd = full;
  ctx.world.emit('cd', { path: full });
}

define(B, 'pwd', (ctx) => { ctx.out(ctx.shell.cwd + '\n'); }, { kind: 'builtin' });
define(B, 'cd', (ctx) => {
  if (ctx.args.length > 1) { ctx.err('bash: cd: too many arguments\n'); return 1; }
  let to = ctx.args[0];
  if (to === '-') {
    if (!ctx.shell.previous) { ctx.err('bash: cd: OLDPWD not set\n'); return 1; }
    to = ctx.shell.previous; ctx.out(to + '\n');
  }
  try { changeDir(ctx, to); } catch (e) { ctx.err(`bash: cd: ${to}: ${ctx.reason(e)}\n`); return 1; }
}, { kind: 'builtin' });

define(B, 'ls', (ctx) => {
  const { flags, rest } = parseArgs(ctx.args);
  if (bad(ctx, flags, ['a', 'A', 'l', 'h', 'R', '1', 'r', 't', 'S', 'd', 'F', 'all', 'color', 'human-readable', 'recursive'])) return 2;
  const all = flags.a || flags.all, long = flags.l, one = flags['1'];
  let code = 0;
  const show = (items, total) => {
    if (flags.t) items.sort((a, b) => b.node.mt - a.node.mt);
    if (flags.S) items.sort((a, b) => size(b.node) - size(a.node));
    if (flags.r) items.reverse();
    if (long) {
      const rows = items.map(({ name, node }) => [modeString(node), node.t === 'd' ? 2 + Object.values(node.kids).filter((k) => k.t === 'd').length : 1, node.own, node.grp, flags.h ? human(size(node)) : size(node), lsDate(node.mt), paint(ctx.c, name, node)]);
      const w = [0, 1, 2, 3, 4].map((i) => Math.max(0, ...rows.map((r) => String(r[i]).length)));
      if (total) { const kb = items.reduce((n, i) => n + (i.node.t === 'd' ? 4 : Math.ceil(size(i.node) / 4096) * 4), 0); ctx.out(`total ${flags.h ? human(kb * 1024) : kb}\n`); }
      ctx.out(rows.map((r) => `${r[0]} ${String(r[1]).padStart(w[1])} ${r[2].padEnd(w[2])} ${r[3].padEnd(w[3])} ${String(r[4]).padStart(w[4])} ${r[5]} ${r[6]}\n`).join(''));
    } else {
      const quote = (n) => (ctx.tty && /[\s'"()&;]/.test(n) ? `'${n}'` : n);
      const cells = items.map(({ name, node }) => { const q = quote(name) + (flags.F && node.t === 'd' ? '/' : ''); return { text: paint(ctx.c, q, node), len: q.length }; });
      ctx.out(ctx.tty && !one ? columns(cells, ctx.cols) : cells.map((c) => c.text + '\n').join(''));
    }
  };
  const targets = rest.length ? rest : ['.'], files = [], dirs = [];
  for (const t of targets) {
    const n = ctx.fs.node(t);
    if (!n) { ctx.err(`ls: cannot access '${t}': No such file or directory\n`); code = 2; } else if (n.t === 'd' && !flags.d) dirs.push(t); else files.push({ name: t, node: n });
  }
  if (files.length) show(files);
  const listDir = (path, first) => {
    let kids;
    try { kids = ctx.fs.list(path); } catch (e) { ctx.err(`ls: cannot open directory '${path}': ${ctx.reason(e)}\n`); code = 2; return; }
    const node = ctx.fs.node(path);
    const items = kids.filter((k) => all || flags.A || !k.startsWith('.')).map((name) => ({ name, node: node.kids[name] }));
    if (all) items.unshift({ name: '.', node }, { name: '..', node: ctx.world.fs.node(dirname(ctx.fs.abs(path))) });
    if (targets.length > 1 || flags.R) ctx.out(`${first ? '' : '\n'}${path}:\n`);
    show(items, true);
    if (flags.R) for (const i of items) if (i.node.t === 'd' && !['.', '..'].includes(i.name)) listDir((path === '/' ? '' : path) + '/' + i.name, false);
  };
  dirs.forEach((d, i) => listDir(d, i === 0 && !files.length));
  return code;
});

define(B, 'mkdir', (ctx) => {
  const { flags, rest } = parseArgs(ctx.args, { takes: ['m'] });
  if (bad(ctx, flags, ['p', 'v', 'm', 'parents', 'verbose'])) return 1;
  if (!rest.length) { ctx.err("mkdir: missing operand\nTry 'mkdir --help' for more information.\n"); return 1; }
  let code = 0;
  for (const d of rest) {
    try { ctx.fs.mkdir(d, { parents: !!(flags.p || flags.parents) }); if (flags.v || flags.verbose) ctx.out(`mkdir: created directory '${d}'\n`); } catch (e) {
      ctx.err(`mkdir: cannot create directory ‘${d}’: ${ctx.reason(e)}\n`); code = 1;
    }
  }
  return code;
});
define(B, 'touch', (ctx) => {
  const { rest } = parseArgs(ctx.args);
  if (!rest.length) { ctx.err("touch: missing file operand\nTry 'touch --help' for more information.\n"); return 1; }
  let code = 0;
  for (const f of rest) {
    const n = ctx.fs.node(f);
    if (n) n.mt = ctx.world.now();
    else try { ctx.fs.write(f, ''); } catch (e) { ctx.err(`touch: cannot touch '${f}': ${ctx.reason(e)}\n`); code = 1; }
  }
  return code;
});
define(B, 'cat', async (ctx) => {
  const { flags, rest } = parseArgs(ctx.args);
  let code = 0, n = 0;
  const show = (s) => ctx.out(flags.n ? s.replace(/^(?=[\s\S])/gm, () => `${String(++n).padStart(6)}\t`) : s);
  if (!rest.length) {
    if (ctx.stdin !== null) { show(ctx.stdin); return 0; }
    ctx.err('cat is waiting for you to type input. The simulator stops it here; give it a file name, such as cat notes.txt\n'); return 130;
  }
  for (const f of rest) {
    try { show(f === '-' ? ctx.stdin ?? '' : ctx.fs.read(f)); } catch (e) { ctx.err(`cat: ${f}: ${ctx.reason(e)}\n`); code = 1; }
  }
  return code;
});

export async function removePaths(ctx, targets, { recursive, force, dirOk, fail }) {
  const found = targets.filter((t) => ctx.fs.exists(t));
  if (found.length) {
    let count = 0;
    for (const t of found) ctx.world.fs.walk(ctx.fs.abs(t), (_, n) => { if (n.t === 'f') count++; });
    const names = found.length > 3 ? `${found.length} items` : found.join(', ');
    if ((recursive || ctx.fs.isFile(found[0])) && !(await ctx.danger(`this deletes ${names}${recursive ? ` (${count} ${count === 1 ? 'file' : 'files'} in all)` : ''} for good. There is no recycle bin.`))) return 1;
  }
  let code = 0;
  for (const t of targets) {
    const n = ctx.fs.node(t);
    if (!n) { if (!force) { fail(t, 'ENOENT'); code = 1; } continue; }
    if (n.t === 'd' && !recursive && !(dirOk && !Object.keys(n.kids).length)) { fail(t, 'EISDIR'); code = 1; continue; }
    if (isInside(ctx.shell.cwd, ctx.fs.abs(t))) { fail(t, 'CWD'); code = 1; continue; }
    try { ctx.fs.remove(t, { recursive }); } catch (e) { fail(t, e.code); code = 1; }
  }
  return code;
}
define(B, 'rm', (ctx) => {
  const { flags, rest } = parseArgs(ctx.args);
  if (bad(ctx, flags, ['r', 'R', 'f', 'i', 'v', 'd', 'recursive', 'force'])) return 1;
  if (!rest.length) { if (flags.f) return 0; ctx.err("rm: missing operand\nTry 'rm --help' for more information.\n"); return 1; }
  if (rest.some((t) => ctx.fs.abs(t) === '/')) { ctx.err("rm: it is dangerous to operate recursively on '/'\nrm: use --no-preserve-root to override this failsafe\n"); return 1; }
  return removePaths(ctx, rest, { recursive: !!(flags.r || flags.R || flags.recursive), force: !!(flags.f || flags.force), dirOk: flags.d,
    fail: (t, code) => ctx.err(code === 'CWD' ? `rm: refusing to remove '.' or '..' directory: skipping '${t}'\n` : `rm: cannot remove '${t}': ${ctx.reason({ code })}\n`) });
});
define(B, 'rmdir', (ctx) => {
  const { rest } = parseArgs(ctx.args);
  if (!rest.length) { ctx.err('rmdir: missing operand\n'); return 1; }
  let code = 0;
  for (const d of rest) try {
    if (ctx.fs.isFile(d)) throw new FsError('ENOTDIR', d);
    ctx.fs.remove(d);
  } catch (e) { ctx.err(`rmdir: failed to remove '${d}': ${ctx.reason(e)}\n`); code = 1; }
  return code;
});

/** cp and mv share the "is the target a folder?" rule. */
export async function transfer(ctx, op, sources, target, { recursive, force, fail, done }) {
  const intoDir = ctx.fs.isDir(target);
  if (sources.length > 1 && !intoDir) { fail(target, 'NOTDIR'); return 1; }
  if (!ctx.win && !intoDir && target.endsWith('/') && ctx.fs.exists(sources[0]) && !ctx.fs.isDir(sources[0])) { fail(sources[0], 'SLASH', target); return 1; }
  let code = 0;
  for (const s of sources) {
    const n = ctx.fs.node(s), to = intoDir ? join(ctx.fs.abs(target), basename(ctx.fs.abs(s))) : ctx.fs.abs(target);
    const shown = intoDir ? target.replace(/[\\/]$/, '') + (ctx.win ? '\\' : '/') + basename(ctx.fs.abs(s)) : target;
    if (!n) { fail(s, 'ENOENT'); code = 1; continue; }
    if (n.t === 'd' && op === 'copy' && !recursive) { fail(s, 'NORECURSE'); code = 1; continue; }
    if (ctx.fs.abs(s) === to) { fail(s, 'SAME', shown); code = 1; continue; }
    const old = ctx.world.fs.node(to);
    if (old?.t === 'f' && !force && !(await ctx.danger(`${shown} already exists and will be replaced.`))) { code = 1; continue; }
    if (old?.t === 'd' && n.t === 'f') { fail(s, 'OVERDIR', shown); code = 1; continue; }
    if (old?.t === 'd' && op === 'move' && Object.keys(old.kids).length) { fail(s, 'ENOTEMPTY', shown); code = 1; continue; }
    try { ctx.fs[op](s, ctx.win ? ctx.show(to) : to); done?.(s, shown); } catch (e) { fail(e.code === 'ENOENT' ? shown : s, e.code === 'ENOENT' ? 'NOPARENT' : e.code, shown); code = 1; }
  }
  return code;
}
define(B, 'cp', (ctx) => {
  const { flags, rest } = parseArgs(ctx.args);
  if (rest.length < 2) { ctx.err(rest.length ? `cp: missing destination file operand after '${rest[0]}'\n` : 'cp: missing file operand\n'); return 1; }
  const to = rest.pop();
  return transfer(ctx, 'copy', rest, to, { recursive: !!(flags.r || flags.R || flags.a || flags.recursive), force: flags.f,
    fail: (p, code, shown) => ctx.err(({ SLASH: `cp: cannot create regular file '${shown}': Not a directory`, NORECURSE: `cp: -r not specified; omitting directory '${p}'`, SAME: `cp: '${p}' and '${shown}' are the same file`, NOTDIR: `cp: target '${p}': No such file or directory`, ENOENT: `cp: cannot stat '${p}': No such file or directory`, EINVAL: `cp: cannot copy a directory, '${p}', into itself, '${shown}'`, NOPARENT: `cp: cannot create regular file '${p}': No such file or directory`, OVERDIR: `cp: cannot overwrite directory '${shown}' with non-directory` }[code] ?? `cp: ${p}: ${ctx.reason({ code })}`) + '\n') });
});
define(B, 'mv', (ctx) => {
  const { flags, rest } = parseArgs(ctx.args);
  if (rest.length < 2) { ctx.err(rest.length ? `mv: missing destination file operand after '${rest[0]}'\n` : 'mv: missing file operand\n'); return 1; }
  const to = rest.pop();
  return transfer(ctx, 'move', rest, to, { force: flags.f,
    fail: (p, code, shown) => ctx.err(({ SLASH: `mv: cannot move '${p}' to '${shown}': Not a directory`, SAME: `mv: '${p}' and '${shown}' are the same file`, NOTDIR: `mv: target '${p}': No such file or directory`, ENOENT: `mv: cannot stat '${p}': No such file or directory`, EINVAL: `mv: cannot move '${p}' to a subdirectory of itself, '${shown}'`, NOPARENT: `mv: cannot move to '${p}': No such file or directory`, OVERDIR: `mv: cannot overwrite directory '${shown}' with non-directory`, ENOTEMPTY: `mv: cannot move '${p}' to '${shown}': Directory not empty` }[code] ?? `mv: cannot move '${p}' to '${shown}': ${ctx.reason({ code })}`) + '\n') });
});

export function treeLines(ctx, start, { all, files = true, depth = 99, ascii = false }) {
  const out = []; let d = 0, f = 0;
  const [mid, end, bar, gap] = ascii ? ['├───', '└───', '│   ', '    '] : ['├── ', '└── ', '│   ', '    '];
  const visit = (node, prefix, level) => {
    if (level > depth) return;
    const kids = Object.keys(node.kids).sort().filter((k) => (all || !k.startsWith('.')) && (files || node.kids[k].t === 'd'));
    kids.forEach((k, i) => {
      const n = node.kids[k], last = i === kids.length - 1;
      n.t === 'd' ? d++ : f++;
      out.push(prefix + (ascii && n.t === 'f' ? (kids.some((x) => node.kids[x].t === 'd') ? bar : gap) : last ? end : mid) + paint(ctx.c, k, n));
      if (n.t === 'd') visit(n, prefix + (last ? gap : bar), level + 1);
    });
  };
  visit(ctx.fs.node(start), '', 1);
  return { out, d, f };
}
define(B, 'tree', (ctx) => {
  const { flags, rest } = parseArgs(ctx.args, { takes: ['L', 'I'] }), at = rest[0] ?? '.';
  if (!ctx.fs.isDir(at)) { ctx.out(`${at}  [error opening dir]\n\n0 directories, 0 files\n`); return 2; }
  ctx.fs.list(at);
  const { out, d, f } = treeLines(ctx, at, { all: flags.a, files: !flags.d, depth: +(flags.L ?? 99) });
  ctx.out(`${ctx.c.blue(at)}\n${out.join('\n')}${out.length ? '\n' : ''}\n${d} ${d === 1 ? 'directory' : 'directories'}${flags.d ? '' : `, ${f} ${f === 1 ? 'file' : 'files'}`}\n`);
});

define(B, 'find', async (ctx) => {
  const starts = [], a = [...ctx.args];
  while (a.length && !a[0].startsWith('-')) starts.push(a.shift());
  const tests = []; let del = false;
  while (a.length) {
    const k = a.shift();
    if (k === '-name' || k === '-iname') { const re = globToRegex(a.shift() ?? '', { ci: k === '-iname' }); tests.push((p) => re.test(basename(p))); }
    else if (k === '-type') { const t = a.shift(); tests.push((_, n) => n.t === t); }
    else if (k === '-empty') tests.push((_, n) => (n.t === 'd' ? !Object.keys(n.kids).length : !n.data));
    else if (k === '-maxdepth') { const m = +a.shift(); tests.maxdepth = m; }
    else if (k === '-not' || k === '!') { const kk = a.shift(), v = a.shift(), re = globToRegex(v ?? '', { slash: kk === '-path' }); tests.push((p, _, shown) => !re.test(kk === '-path' ? shown : basename(p))); }
    else if (k === '-path') { const re = globToRegex(a.shift() ?? '', { slash: true }); tests.push((_, __, shown) => re.test(shown)); }
    else if (k === '-delete') del = true;
    else { ctx.err(`find: unknown predicate '${k}'\n`); return 1; }
  }
  let code = 0; const hits = [];
  for (const s of starts.length ? starts : ['.']) {
    const base = ctx.fs.abs(s);
    if (!ctx.world.fs.exists(base)) { ctx.err(`find: ‘${s}’: No such file or directory\n`); code = 1; continue; }
    ctx.world.fs.walk(base, (p, n) => {
      const tail = p === base ? '' : p.slice(base === '/' ? 0 : base.length), shown = (s === '/' ? '' : s) + tail || '/';
      const depth = tail.split('/').length - 1;
      if (tests.every((t) => t(p, n, shown))) hits.push([shown, p]);
      if (n.t === 'd' && !ctx.fs.can(n, 'r')) { ctx.err(`find: ‘${shown}’: Permission denied\n`); code = 1; return false; }
      return !(tests.maxdepth !== undefined && depth >= tests.maxdepth);
    });
  }
  ctx.world.emit('read', { path: ctx.shell.cwd, dir: true });
  if (!del) { ctx.out(hits.map((h) => h[0] + '\n').join('')); return code; }
  if (hits.length && !(await ctx.danger(`-delete removes ${hits.length} matching items for good.`))) return 1;
  for (const [, p] of hits.reverse()) ctx.fs.remove(p, { recursive: true });
  return code;
});

define(B, 'chmod', (ctx) => {
  const args = ctx.args.filter((a) => a !== '-R'), rec = args.length !== ctx.args.length, [spec, ...files] = args;
  if (!files.length) { ctx.err('chmod: missing operand\n'); return 1; }
  let code = 0;
  const apply = (mode) => {
    if (/^[0-7]{3,4}$/.test(spec)) return parseInt(spec, 8);
    for (const part of spec.split(',')) {
      const m = /^([ugoa]*)([+=-])([rwx]*)$/.exec(part);
      if (!m) return null;
      const who = m[1].replace('a', 'ugo') || 'ugo', bits = [...m[3]].reduce((n, c) => n | { r: 4, w: 2, x: 1 }[c], 0);
      for (const w of who) { const s = { u: 6, g: 3, o: 0 }[w]; mode = m[2] === '+' ? mode | (bits << s) : m[2] === '-' ? mode & ~(bits << s) : (mode & ~(7 << s)) | (bits << s); }
    }
    return mode;
  };
  if (apply(0) === null) { ctx.err(`chmod: invalid mode: ‘${spec}’\n`); return 1; }
  for (const f of files) {
    const n = ctx.fs.node(f);
    if (!n) { ctx.err(`chmod: cannot access '${f}': No such file or directory\n`); code = 1; continue; }
    if (ctx.user !== 'root' && n.own !== ctx.user) { ctx.err(`chmod: changing permissions of '${f}': Operation not permitted\n`); code = 1; continue; }
    if (rec) ctx.world.fs.walk(ctx.fs.abs(f), (_, k) => { k.mode = apply(k.mode); }); else n.mode = apply(n.mode);
    ctx.world.emit('fs', { op: 'chmod', path: ctx.fs.abs(f) });
  }
  return code;
});
define(B, 'stat', (ctx) => {
  let code = 0;
  for (const f of ctx.args) {
    const n = ctx.fs.node(f);
    if (!n) { ctx.err(`stat: cannot statx '${f}': No such file or directory\n`); code = 1; continue; }
    ctx.out(`  File: ${f}\n  Size: ${size(n)}\t${n.t === 'd' ? 'directory' : n.data ? 'regular file' : 'regular empty file'}\nAccess: (0${n.mode.toString(8)}/${modeString(n)})  Uid: ${n.own}   Gid: ${n.grp}\nModify: ${lsDate(n.mt)}\n`);
  }
  return code;
});
define(B, 'file', (ctx) => {
  for (const f of ctx.args) {
    const n = ctx.fs.node(f);
    ctx.out(`${f}: ${!n ? 'cannot open (No such file or directory)' : n.t === 'd' ? 'directory' : !n.data ? 'empty' : f.endsWith('.json') ? 'JSON text data' : /^#!/.test(n.data) ? 'script, ASCII text executable' : /^<!doctype/i.test(n.data) ? 'HTML document, ASCII text' : 'ASCII text'}\n`);
  }
});
