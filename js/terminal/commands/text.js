// Bash: reading, searching and shaping text.
import { define } from '../registry.js';
import { parseArgs, lines, byteLength } from '../../core/util.js';
import { basename } from '../../filesystem/paths.js';
import { diffHunks } from '../../git/diff.js';

const B = ['bash'];
/** Reads named files, or piped input when there are none. */
export function inputs(ctx, files) {
  if (!files.length) {
    if (ctx.stdin !== null) return [{ name: '-', text: ctx.stdin }];
    ctx.err(`${ctx.name}: no file given and nothing piped in. A real ${ctx.name} would wait for typed input.\n`);
    return null;
  }
  const out = [];
  for (const f of files) try { out.push({ name: f, text: ctx.fs.read(f) }); } catch (e) {
    ctx.err(`${ctx.name}: ${['head', 'tail'].includes(ctx.name) ? `cannot open '${f}' for reading` : ctx.name === 'sort' ? `cannot read: ${f}` : f}: ${ctx.reason(e)}\n`); out.failed = true;
  }
  return out;
}

define(B, 'echo', (ctx) => {
  let a = [...ctx.args], nl = true, esc = false;
  while (/^-[neE]+$/.test(a[0] ?? '')) { const f = a.shift(); if (f.includes('n')) nl = false; if (f.includes('e')) esc = true; }
  const s = a.join(' ');
  ctx.out((esc ? s.replace(/\\n/g, '\n').replace(/\\t/g, '\t') : s) + (nl ? '\n' : ''));
}, { kind: 'builtin' });
define(B, 'printf', (ctx) => {
  const [f = '', ...a] = ctx.args; let i = 0;
  const once = () => f.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/%[sd]/g, () => a[i++] ?? '');
  let s = once(); while (i < a.length && /%[sd]/.test(f)) s += once();
  ctx.out(s);
}, { kind: 'builtin' });

export function grepText(ctx, files, pattern, { ci, invert, num, count, namesOnly, word, fixed, quiet, only }) {
  let re;
  try { re = new RegExp((word ? '\\b(?:' : '(?:') + (fixed ? pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : pattern.replace(/\\([|+?(){}])/g, '$1')) + (word ? ')\\b' : ')'), ci ? 'gi' : 'g'); } catch { ctx.err(`${ctx.name}: Invalid regular expression\n`); return 2; }
  let hits = 0;
  for (const { name, text } of files) {
    let n = 0;
    lines(text).forEach((line, i) => {
      re.lastIndex = 0;
      if (re.test(line) === !!invert) return;
      n++; hits++;
      if (count || namesOnly || quiet) return;
      const pre = (files.many ? ctx.c.magenta(name) + ctx.c.cyan(':') : '') + (num ? ctx.c.green(i + 1) + ctx.c.cyan(':') : '');
      if (only && !invert) { re.lastIndex = 0; for (const m of line.matchAll(re)) ctx.out(pre + ctx.c.red(m[0]) + '\n'); return; }
      ctx.out(pre + (invert ? line : line.replace(re, (m) => (m ? ctx.c.red(m) : m))) + '\n');
    });
    if (count) ctx.out(`${files.many ? name + ':' : ''}${n}\n`);
    if (namesOnly && n) ctx.out(name + '\n');
  }
  return hits ? 0 : 1;
}
export function filesUnder(ctx, roots, keep = () => true) {
  const out = [];
  for (const r of roots) {
    const base = ctx.fs.abs(r);
    ctx.world.fs.walk(base, (p, n) => {
      if (n.t === 'd') return;
      const shown = p === base ? r : (r === '.' && ctx.name !== 'grep' ? '' : r.replace(/\/$/, '') + '/') + p.slice(base === '/' ? 1 : base.length + 1);
      if (keep(basename(p))) out.push({ name: shown, text: n.data, path: p });
    });
  }
  return out;
}
define(B, 'grep', (ctx) => {
  const { flags, rest } = parseArgs(ctx.args, { takes: ['e', 'include', 'exclude-dir', 'A', 'B', 'C'] });
  const pattern = flags.e ?? rest.shift();
  if (pattern === undefined) { ctx.err("Usage: grep [OPTION]... PATTERNS [FILE]...\nTry 'grep --help' for more information.\n"); return 2; }
  const rec = flags.r || flags.R || flags.recursive;
  let files, failed = false;
  if (rec) {
    const skip = [flags['exclude-dir'] ?? []].flat(), inc = flags.include;
    files = filesUnder(ctx, rest.length ? rest : ['.'], (b) => !inc || new RegExp('^' + inc.replace(/\./g, '\\.').replace(/\*/g, '.*') + '$').test(b)).filter((f) => !skip.some((d) => f.path.includes(`/${d}/`)));
    files.many = true;
    ctx.world.emit('read', { path: ctx.shell.cwd, dir: true });
  } else {
    if (!rest.length && ctx.stdin === null) return inputs(ctx, []) ?? 2;
    const dirs = rest.filter((f) => ctx.fs.isDir(f));
    dirs.forEach((d) => ctx.err(`grep: ${d}: Is a directory\n`));
    files = inputs(ctx, rest.filter((f) => !dirs.includes(f)));
    if (dirs.length && !rest.some((f) => !dirs.includes(f))) return 2;
    failed = files.failed; files.many = rest.length > 1;
  }
  const code = grepText(ctx, files, pattern, { ci: flags.i || flags['ignore-case'], invert: flags.v, num: flags.n, count: flags.c, namesOnly: flags.l, word: flags.w, fixed: flags.F, quiet: flags.q, only: flags.o });
  return failed ? 2 : code;
});

const slice = (fromEnd) => (ctx) => {
  const { flags, rest } = parseArgs(ctx.args, { takes: ['n', 'c', 'lines'] });
  const short = Object.keys(flags).find((k) => /^\d+$/.test(k));
  const n = parseInt(flags.n ?? flags.lines ?? short ?? 10, 10);
  if (Number.isNaN(n)) { ctx.err(`${ctx.name}: invalid number of lines: ‘${flags.n}’\n`); return 1; }
  if (flags.f) { ctx.err('tail -f keeps watching a file. The simulator shows the current end of it.\n'); }
  const src = inputs(ctx, rest);
  if (!src) return 1;
  src.forEach((f, i) => {
    if (src.length > 1) ctx.out(`${i ? '\n' : ''}==> ${f.name} <==\n`);
    const l = lines(f.text), part = fromEnd ? l.slice(-Math.abs(n) || l.length) : l.slice(0, n);
    ctx.out(part.join('\n') + (part.length ? '\n' : ''));
  });
  return src.failed ? 1 : 0;
};
define(B, 'head', slice(false));
define(B, 'tail', slice(true));

define(B, 'sort', (ctx) => {
  const { flags, rest } = parseArgs(ctx.args, { takes: ['k', 't'] }), src = inputs(ctx, rest);
  if (!src || src.failed) return 2;
  let l = src.flatMap((f) => lines(f.text));
  const key = (s) => (flags.k ? s.trim().split(flags.t ?? /\s+/)[parseInt(flags.k, 10) - 1] ?? '' : s);
  const words = new Intl.Collator('en');
  l.sort((a, b) => (flags.n || flags.h ? (parseFloat(key(a)) || 0) - (parseFloat(key(b)) || 0) : 0) || words.compare(key(a), key(b)));
  if (flags.r) l.reverse();
  if (flags.u) l = [...new Set(l)];
  ctx.out(l.map((x) => x + '\n').join(''));
});
define(B, 'uniq', (ctx) => {
  const { flags, rest } = parseArgs(ctx.args), src = inputs(ctx, rest);
  if (!src) return 1;
  const runs = [];
  for (const x of lines(src[0]?.text ?? '')) (runs.at(-1)?.x === x ? runs.at(-1).n++ : runs.push({ x, n: 1 }));
  ctx.out(runs.filter((r) => !flags.d || r.n > 1).map((r) => (flags.c ? String(r.n).padStart(7) + ' ' : '') + r.x + '\n').join(''));
});
define(B, 'wc', (ctx) => {
  const { flags, rest } = parseArgs(ctx.args), src = inputs(ctx, rest);
  if (!src) return 1;
  const pick = flags.l || flags.w || flags.c || flags.m ? ['l', 'w', 'c', 'm'].filter((k) => flags[k]) : ['l', 'w', 'c'];
  const count = (t) => ({ l: (t.match(/\n/g) ?? []).length, w: (t.match(/\S+/g) ?? []).length, c: byteLength(t), m: [...t].length });
  const rows = src.map((f) => ({ ...count(f.text), name: f.name }));
  if (rows.length > 1) rows.push({ ...Object.fromEntries(pick.map((k) => [k, rows.reduce((n, r) => n + r[k], 0)])), name: 'total' });
  const w = pick.length === 1 && rows.length === 1 ? 0 : rest.length ? Math.max(...rows.flatMap((r) => pick.map((k) => String(r[k]).length))) : 7;
  ctx.out(rows.map((r) => pick.map((k) => String(r[k]).padStart(w)).join(' ') + (r.name === '-' ? '' : ' ' + r.name) + '\n').join(''));
  return src.failed ? 1 : 0;
});
define(B, 'cut', (ctx) => {
  const { flags, rest } = parseArgs(ctx.args, { takes: ['d', 'f', 'c'] }), src = inputs(ctx, rest);
  if (!src) return 1;
  const want = String(flags.f ?? '1').split(',').flatMap((p) => { const [a, b] = p.split('-').map(Number); return p.includes('-') ? Array.from({ length: (b || a + 20) - a + 1 }, (_, i) => a + i) : [a]; });
  ctx.out(src.flatMap((f) => lines(f.text)).map((l) => { const d = flags.d ?? '\t', p = l.split(d); return (p.length === 1 ? l : want.map((i) => p[i - 1]).filter((x) => x !== undefined).join(d)) + '\n'; }).join(''));
});
define(B, 'tee', (ctx) => {
  const { flags, rest } = parseArgs(ctx.args);
  for (const f of rest) ctx.fs.write(f, (flags.a && ctx.fs.isFile(f) ? ctx.fs.read(f) : '') + (ctx.stdin ?? ''));
  ctx.out(ctx.stdin ?? '');
});
define(B, 'less', (ctx) => {
  const { rest } = parseArgs(ctx.args), src = inputs(ctx, rest);
  if (!src || src.failed) return 1;
  ctx.out(src.map((f) => f.text).join(''));
  if (ctx.tty) ctx.err(ctx.c.dim('(END) A real less shows one screen at a time: Space for the next page, q to quit.') + '\n');
});
define(B, 'diff', (ctx) => {
  const { rest } = parseArgs(ctx.args), src = inputs(ctx, rest);
  if (!src || src.failed || src.length < 2) return 2;
  if (src[0].text === src[1].text) return 0;
  ctx.out(`--- ${src[0].name}\n+++ ${src[1].name}\n` + diffHunks(src[0].text, src[1].text).map((h) => h.header + '\n' + h.lines.map((l) => (l[0] === '+' ? ctx.c.green(l) : l[0] === '-' ? ctx.c.red(l) : l) + '\n').join('')).join(''));
  return 1;
});

/** nano, code and notepad open the built-in editor on the simulated file. */
export async function openEditor(ctx, file) {
  if (!file) { ctx.err(`Give ${ctx.name} a file name, such as ${ctx.name} notes.txt\n`); return 1; }
  if (ctx.fs.isDir(file)) { ctx.world.emit('explore', { path: ctx.fs.abs(file) }); ctx.out(ctx.c.dim('The Files panel shows this folder.') + '\n'); return 0; }
  const before = ctx.fs.isFile(file) ? ctx.fs.read(file) : '';
  const parent = ctx.fs.abs(file).replace(/\/[^/]*$/, '') || '/';
  if (!ctx.world.fs.isDir(parent)) { ctx.err(`${ctx.name}: the folder for ${file} does not exist\n`); return 1; }
  const node = ctx.fs.node(file);
  if (node && !ctx.fs.can(node, 'w')) ctx.err(`${file} is read-only for ${ctx.user}.\n`);
  const after = await ctx.edit(ctx.show(ctx.fs.abs(file)), before);
  if (after === null || (after === before && node)) { ctx.out(ctx.c.dim('Closed without saving changes.') + '\n'); return 0; }
  ctx.fs.write(file, after);
  ctx.world.emit('edited', { path: ctx.fs.abs(file) });
  ctx.out(ctx.c.dim(`Saved ${file}`) + '\n');
}
define(B, ['nano', 'vim', 'vi'], (ctx) => openEditor(ctx, ctx.args.find((a) => !a.startsWith('-'))), { kind: 'builtin' });
define(['bash', 'ps', 'cmd'], 'code', (ctx) => openEditor(ctx, ctx.args.find((a) => !a.startsWith('-'))), { kind: 'builtin' });
define(['ps', 'cmd'], 'notepad', (ctx) => openEditor(ctx, ctx.args[0]), { kind: 'builtin' });
