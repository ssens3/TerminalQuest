// PowerShell cmdlets and CMD built-ins. They share the filesystem but not the Unix flags, on purpose.
import { define } from '../registry.js';
import { FsError } from '../../filesystem/vfs.js';
import { basename, dirname, join, toWindows } from '../../filesystem/paths.js';
import { hasGlob } from '../../filesystem/glob.js';
import { changeDir, removePaths, transfer, treeLines } from './files.js';
import { filesUnder } from './text.js';
import { winDate, psDate, size, table } from './format.js';
import { lines, byteLength, DAYS, two } from '../../core/util.js';

const PS = ['ps'], CMD = ['cmd'];
const cmdlet = (names, run) => { define(PS, names[0], run, { kind: 'cmdlet' }); for (const a of names.slice(1)) define(PS, a, (ctx) => run({ ...ctx, name: names[0] }), { kind: 'cmdlet', alias: names[0] }); };

/** PowerShell parameters: -Name value, matched by any unambiguous beginning. */
function psArgs(ctx, { on = [], take = [], max = 1 }) {
  const opt = {}, pos = [];
  for (let i = 0; i < ctx.args.length; i++) {
    const a = ctx.args[i];
    if (!/^-[A-Za-z]/.test(a)) { pos.push(a); continue; }
    const key = a.slice(1).toLowerCase(), hit = [...on, ...take].filter((p) => p.toLowerCase().startsWith(key)), exact = hit.find((p) => p.toLowerCase() === key) ?? (hit.length === 1 ? hit[0] : null);
    if (!exact) { ctx.err(`${ctx.name}: ${hit.length ? `Parameter cannot be processed because the parameter name '${a.slice(1)}' is ambiguous.` : `A parameter cannot be found that matches parameter name '${a.slice(1)}'.`}\n`); return null; }
    opt[exact] = take.includes(exact) ? ctx.args[++i] ?? '' : true;
  }
  if (pos.length > max) { ctx.err(`${ctx.name}: A positional parameter cannot be found that accepts argument '${pos[max]}'.\n`); return null; }
  return { opt, pos };
}
const split = (s) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const missing = (ctx, p) => ctx.err(`${ctx.name}: Cannot find path '${toWindows(ctx.fs.abs(p))}' because it does not exist.\n`);
const each = (ctx, p) => split(p).flatMap((x) => { const g = ctx.glob(x); return g.length ? g : hasGlob(x) ? [] : [x]; });

cmdlet(['Get-Location', 'pwd', 'gl'], (ctx) => ctx.out(ctx.tty ? `\nPath\n----\n${toWindows(ctx.shell.cwd)}\n\n` : toWindows(ctx.shell.cwd) + '\n'));
cmdlet(['Set-Location', 'cd', 'sl', 'chdir'], (ctx) => {
  const a = psArgs(ctx, { take: ['Path', 'LiteralPath'] }); if (!a) return 1;
  let to = a.opt.Path ?? a.pos[0];
  if (to === '-') to = ctx.shell.previous ? toWindows(ctx.shell.previous) : undefined;
  try { changeDir(ctx, to); } catch { missing(ctx, to); return 1; }
});
cmdlet(['Get-ChildItem', 'ls', 'dir', 'gci'], (ctx) => {
  const a = psArgs(ctx, { on: ['Force', 'Recurse', 'Name', 'File', 'Directory', 'Hidden'], take: ['Path', 'Filter', 'Include', 'Depth'], max: 2 }); if (!a) return 1;
  const at = a.opt.Path ?? a.pos[0] ?? '.', filter = a.opt.Filter ?? a.pos[1];
  const mode = (n) => (n.t === 'd' ? 'd----' : '-a---');
  const dirs = new Map(), put = (dir, name, node) => { if (!dirs.has(dir)) dirs.set(dir, []); dirs.get(dir).push([name, node]); };
  const visit = (dir, path) => {
    const kids = ctx.fs.list(path);
    for (const k of kids) {
      const n = ctx.world.fs.node(join(dir, k)), hidden = k.startsWith('.');
      const fits = !filter || new RegExp('^' + filter.replace(/\./g, '\\.').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i').test(k);
      if ((!hidden || a.opt.Force || k !== '.git') && fits && !(a.opt.File && n.t === 'd') && !(a.opt.Directory && n.t === 'f')) put(dir, ctx.fs.shownName(dir, k), n);
      if (a.opt.Recurse && n.t === 'd' && (k !== '.git' || a.opt.Force)) visit(join(dir, k), toWindows(join(dir, k)));
    }
  };
  if (hasGlob(at)) { for (const p of ctx.glob(at)) put(dirname(ctx.fs.abs(p)), basename(p), ctx.fs.node(p)); } else {
    const n = ctx.fs.node(at); if (!n) { missing(ctx, at); return 1; }
    if (n.t === 'f') put(dirname(ctx.fs.abs(at)), basename(ctx.fs.abs(at)), n); else visit(ctx.fs.abs(at), at);
  }
  if (a.opt.Name) { for (const [d, l] of dirs) ctx.out(l.map(([k]) => toWindows(join(d, k)).slice(toWindows(ctx.fs.abs(at)).length + 1) + '\n').join('')); return; }
  for (const [d, l] of dirs) {
    l.sort((x, y) => (x[1].t === y[1].t ? 0 : x[1].t === 'd' ? -1 : 1));
    if (ctx.tty) ctx.out(`\n    Directory: ${toWindows(d)}\n\n${ctx.c.green('Mode                 LastWriteTime         Length Name')}\n${ctx.c.green('----                 -------------         ------ ----')}\n`);
    ctx.out(l.map(([k, n]) => (ctx.tty ? `${mode(n)}${psDate(n.mt).padStart(29)} ${String(n.t === 'd' ? '' : size(n)).padStart(14)} ${n.t === 'd' ? ctx.c.blue(k) : k}\n` : k + '\n')).join(''));
  }
  if (ctx.tty && dirs.size) ctx.out('\n');
});
cmdlet(['New-Item', 'ni'], (ctx) => {
  const a = psArgs(ctx, { on: ['Force'], take: ['Path', 'Name', 'ItemType', 'Type', 'Value'] }); if (!a) return 1;
  const type = (a.opt.ItemType ?? a.opt.Type ?? 'File').toLowerCase(), base = a.opt.Path ?? a.pos[0];
  const list = split(a.opt.Name && base ? base + '\\' + a.opt.Name : base ?? a.opt.Name);
  let code = 0;
  for (const p of list) try {
    if (type.startsWith('d')) ctx.fs.mkdir(p, { parents: true });
    else { if (ctx.fs.exists(p) && !a.opt.Force) throw new FsError('EEXIST', p); ctx.fs.write(p, a.opt.Value ?? ''); }
    const n = ctx.fs.node(p); ctx.out(`\n    Directory: ${toWindows(dirname(ctx.fs.abs(p)))}\n\nMode                 LastWriteTime         Length Name\n----                 -------------         ------ ----\n${n.t === 'd' ? 'd----' : '-a---'}${psDate(n.mt).padStart(29)} ${String(n.t === 'd' ? '' : size(n)).padStart(14)} ${basename(ctx.fs.abs(p))}\n\n`);
  } catch (e) { ctx.err(e.code === 'EEXIST' ? `New-Item: The file '${toWindows(ctx.fs.abs(p))}' already exists.\n` : `New-Item: Could not find a part of the path '${toWindows(ctx.fs.abs(p))}'.\n`); code = 1; }
  return code;
});
define(PS, ['mkdir', 'md'], (ctx) => {
  const a = psArgs(ctx, { on: ['Force'], take: ['Path'] }); if (!a) return 1;
  let code = 0;
  for (const p of split(a.opt.Path ?? a.pos[0])) {
    if (ctx.fs.exists(p) && !a.opt.Force) { ctx.err(`New-Item: An item with the specified name ${toWindows(ctx.fs.abs(p))} already exists.\n`); code = 1; continue; }
    ctx.fs.mkdir(p, { parents: true });
    ctx.out(`\n    Directory: ${toWindows(dirname(ctx.fs.abs(p)))}\n\nMode                 LastWriteTime         Length Name\n----                 -------------         ------ ----\nd----${psDate(ctx.world.now()).padStart(29)}                ${basename(ctx.fs.abs(p))}\n\n`);
  }
  return code;
}, { kind: 'builtin' });
cmdlet(['Get-Content', 'cat', 'type', 'gc'], (ctx) => {
  const a = psArgs(ctx, { on: ['Raw', 'Wait'], take: ['Path', 'TotalCount', 'Head', 'First', 'Tail', 'Last'] }); if (!a) return 1;
  let code = 0;
  for (const p of each(ctx, a.opt.Path ?? a.pos[0])) {
    if (!ctx.fs.isFile(p)) { missing(ctx, p); code = 1; continue; }
    let l = lines(ctx.fs.read(p)); const h = a.opt.TotalCount ?? a.opt.Head ?? a.opt.First, t = a.opt.Tail ?? a.opt.Last;
    if (h) l = l.slice(0, +h); if (t) l = l.slice(-t);
    ctx.out(l.map((x) => x + '\n').join(''));
  }
  return code;
});
const setContent = (append) => (ctx) => {
  const a = psArgs(ctx, { on: ['Force'], take: ['Path', 'Value', 'Encoding'], max: 2 }); if (!a) return 1;
  const p = a.opt.Path ?? a.pos.shift(), v = a.opt.Value ?? a.pos.shift() ?? (ctx.stdin ?? '').replace(/\n$/, '');
  ctx.fs.write(p, (append && ctx.fs.isFile(p) ? ctx.fs.read(p) : '') + v + '\n');
};
cmdlet(['Set-Content'], setContent(false));
cmdlet(['Add-Content', 'ac'], setContent(true));
cmdlet(['Out-File'], (ctx) => { ctx.args = ctx.args.map((a) => (/^-filepath$/i.test(a) ? '-Path' : a)); return setContent(ctx.args.some((x) => /^-append$/i.test(x)))({ ...ctx, args: ctx.args.filter((x) => !/^-append$/i.test(x)) }); });
cmdlet(['Write-Output', 'echo', 'write'], (ctx) => ctx.out(ctx.args.join(ctx.args.length > 1 ? '\n' : '') + '\n'));
cmdlet(['Out-Null'], () => 0);
cmdlet(['Write-Host'], (ctx) => ctx.out(ctx.args.join(' ') + '\n'));
cmdlet(['Remove-Item', 'rm', 'rmdir', 'del', 'erase', 'rd', 'ri'], async (ctx) => {
  const a = psArgs(ctx, { on: ['Recurse', 'Force', 'Confirm'], take: ['Path'] }); if (!a) return 1;
  const list = each(ctx, a.opt.Path ?? a.pos[0]);
  const full = list.find((p) => ctx.fs.isDir(p) && ctx.world.fs.list(ctx.fs.abs(p)).length);
  let recursive = !!a.opt.Recurse;
  if (full && !recursive) {
    const r = await ctx.ask(`\nConfirm\nThe item at ${toWindows(ctx.fs.abs(full))} has children and the Recurse parameter was not specified. If you continue, all children will be removed with the item. Are you sure you want to continue?\n[Y] Yes  [N] No  (default is "Y"): `);
    if (/^n/i.test(r)) return 0; recursive = true;
  }
  return removePaths(ctx, list, { recursive, dirOk: true, fail: (p, code) => (code === 'ENOENT' ? missing(ctx, p) : ctx.err(`Remove-Item: ${code === 'CWD' ? `Cannot remove the item at '${toWindows(ctx.fs.abs(p))}' because it is in use.` : `Access to the path '${toWindows(ctx.fs.abs(p))}' is denied.`}\n`)) });
});
const psTransfer = (op, name) => (ctx) => {
  const a = psArgs(ctx, { on: ['Recurse', 'Force'], take: ['Path', 'Destination'], max: 2 }); if (!a) return 1;
  const from = each(ctx, a.opt.Path ?? a.pos.shift()), to = a.opt.Destination ?? a.pos.shift() ?? '.';
  // Copy-Item on a folder without -Recurse makes an empty folder
  if (op === 'copy' && !a.opt.Recurse && from.length === 1 && ctx.fs.isDir(from[0])) { ctx.fs.mkdir(ctx.fs.isDir(to) ? to + '\\' + basename(ctx.fs.abs(from[0])) : to); return 0; }
  return transfer(ctx, op, from, to, { recursive: true, fail: (p, code, shown) => (code === 'ENOENT' ? missing(ctx, p) : ctx.err(`${name}: ${code === 'SAME' ? `Cannot overwrite the item ${p} with itself.` : `Could not find a part of the path '${toWindows(ctx.fs.abs(shown ?? p))}'.`}\n`)) });
};
cmdlet(['Copy-Item', 'cp', 'copy', 'cpi'], psTransfer('copy', 'Copy-Item'));
cmdlet(['Move-Item', 'mv', 'move', 'mi'], psTransfer('move', 'Move-Item'));
cmdlet(['Rename-Item', 'ren', 'rni'], (ctx) => {
  const a = psArgs(ctx, { take: ['Path', 'NewName'], max: 2 }); if (!a) return 1;
  const p = a.opt.Path ?? a.pos.shift(), n = a.opt.NewName ?? a.pos.shift();
  if (!ctx.fs.exists(p)) { missing(ctx, p); return 1; }
  const to = join(dirname(ctx.fs.abs(p)), n);
  if (ctx.world.fs.exists(to)) { ctx.err('Rename-Item: Cannot create a file when that file already exists.\n'); return 1; }
  ctx.fs.move(p, toWindows(to));
});
cmdlet(['Test-Path'], (ctx) => ctx.out((ctx.fs.exists(ctx.args.at(-1) ?? '') ? 'True' : 'False') + '\n'));
cmdlet(['Get-Date'], (ctx) => { const d = new Date(ctx.world.now()); ctx.out(`\n${d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} ${d.toLocaleTimeString('en-US')}\n\n`); });
cmdlet(['Get-History', 'history', 'h', 'ghy'], (ctx) => ctx.out('\n' + table([['Id', 'CommandLine'], ['--', '-----------'], ...ctx.shell.history.map((l, i) => [i + 1, l])], [0], 1) + '\n'));
cmdlet(['Select-String', 'sls'], (ctx) => {
  const a = psArgs(ctx, { on: ['CaseSensitive', 'Quiet', 'NotMatch', 'List'], take: ['Pattern', 'Path'], max: 2 }); if (!a) return 1;
  const pat = a.opt.Pattern ?? a.pos.shift(), path = a.opt.Path ?? a.pos.shift(); let re;
  try { re = new RegExp(pat ?? '', a.opt.CaseSensitive ? '' : 'i'); } catch { ctx.err(`Select-String: The string ${pat} is not a valid regular expression.\n`); return 1; }
  const src = path ? each(ctx, path).filter((p) => ctx.fs.isFile(p)).map((p) => ({ name: p, text: ctx.fs.read(p) })) : [{ name: null, text: ctx.stdin ?? '' }];
  let n = 0;
  for (const f of src) lines(f.text).forEach((l, i) => { if (re.test(l) !== !!a.opt.NotMatch) { n++; if (!a.opt.Quiet) ctx.out((f.name ? `${f.name}:${i + 1}:` : '') + l + '\n'); } });
  if (a.opt.Quiet) ctx.out((n ? 'True' : 'False') + '\n');
  return 0;
});
cmdlet(['Sort-Object', 'sort'], (ctx) => { let l = lines(ctx.stdin ?? '').sort((a, b) => a.localeCompare(b, 'en')); if (ctx.args.some((a) => /^-u/i.test(a))) l = [...new Set(l)]; if (ctx.args.some((a) => /^-d/i.test(a))) l.reverse(); ctx.out(l.map((x) => x + '\n').join('')); });
cmdlet(['Measure-Object', 'measure'], (ctx) => { const t = ctx.stdin ?? '', a = ctx.args.join(' ').toLowerCase(), l = lines(t); ctx.out(/-(l|w|c)/.test(a) ? `\n${a.includes('-l') ? `Lines      : ${l.filter((x) => x.trim()).length}\n` : ''}${a.includes('-w') ? `Words      : ${(t.match(/\S+/g) ?? []).length}\n` : ''}${a.includes('-c') ? `Characters : ${t.length}\n` : ''}\n` : `\nCount             : ${l.length}\n\n`); });
cmdlet(['Select-Object', 'select'], (ctx) => { const a = psArgs(ctx, { on: ['Unique'], take: ['First', 'Last', 'Skip'] }); if (!a) return 1; let l = lines(ctx.stdin ?? ''); if (a.opt.Skip) l = l.slice(+a.opt.Skip); if (a.opt.First) l = l.slice(0, +a.opt.First); if (a.opt.Last) l = l.slice(-a.opt.Last); if (a.opt.Unique) l = [...new Set(l)]; ctx.out(l.map((x) => x + '\n').join('')); });

// ---------- CMD ----------
const cmdArgs = (ctx) => ({ flags: new Set(ctx.args.filter((a) => /^\/[a-z?]/i.test(a)).map((a) => a.slice(1).toLowerCase())), rest: ctx.args.filter((a) => !/^\/[a-z?]/i.test(a)) });
const nope = (ctx, s) => { ctx.err(s + '\n'); return 1; };
const NOFILE = 'The system cannot find the file specified.', NOPATH = 'The system cannot find the path specified.', SYNTAX = 'The syntax of the command is incorrect.';
const b = { kind: 'builtin' };

define(CMD, ['cd', 'chdir'], (ctx) => {
  const { rest } = cmdArgs(ctx), to = rest.join(' ');
  if (!to) { ctx.out(toWindows(ctx.shell.cwd) + '\n'); return; }
  try { changeDir(ctx, to); } catch (e) { return nope(ctx, e.code === 'ENOTDIR' ? 'The directory name is invalid.' : NOPATH); }
}, b);
define(CMD, 'dir', (ctx) => {
  const { flags, rest } = cmdArgs(ctx), at = rest[0] ?? '.', glob = hasGlob(at);
  const folder = glob ? (/[\\/]/.test(at) ? at.replace(/[\\/][^\\/]*$/, '') : '.') : at, node = ctx.fs.node(folder);
  if (!node) return nope(ctx, 'File Not Found');
  const isFile = node.t === 'f', dir = isFile ? dirname(ctx.fs.abs(at)) : ctx.fs.abs(folder);
  const all = isFile ? [basename(ctx.fs.abs(at))] : glob ? ctx.glob(at).map((p) => basename(p.replace(/\\/g, '/'))) : ctx.fs.list(folder);
  const list = all.filter((k) => k !== '.git' || flags.has('a')).map((k) => [ctx.fs.shownName(dir, k), ctx.world.fs.node(join(dir, k))]);
  if (!list.length && glob) return nope(ctx, 'File Not Found');
  if (flags.has('s') && flags.has('b')) { ctx.world.fs.walk(dir, (p) => { if (p !== dir) ctx.out(toWindows(p) + '\n'); return !p.endsWith('/.git'); }); return; }
  if (flags.has('b')) { ctx.out(list.map(([k]) => k + '\n').join('')); return; }
  const row = (n, k) => `${winDate(n.mt, true)}    ${n.t === 'd' ? '<DIR>         ' : size(n).toLocaleString('en-US').padStart(14)} ${k}\n`;
  const files = list.filter(([, n]) => n.t === 'f'), dots = !glob && !isFile && dir !== '/' ? [[node, '.'], [node, '..']] : [];
  ctx.out(` Volume in drive C has no label.\n Volume Serial Number is 5A1E-0C0D\n\n Directory of ${toWindows(dir)}\n\n${dots.map(([n, k]) => row(n, k)).join('')}${list.map(([k, n]) => row(n, k)).join('')}${String(files.length).padStart(16)} File(s)${files.reduce((n, [, f]) => n + size(f), 0).toLocaleString('en-US').padStart(15)} bytes\n${String(list.length - files.length + dots.length).padStart(16)} Dir(s)  210,453,397,504 bytes free\n`);
}, b);
define(CMD, ['mkdir', 'md'], (ctx) => {
  const { rest } = cmdArgs(ctx); if (!rest.length) return nope(ctx, SYNTAX);
  let code = 0;
  for (const p of rest) { if (ctx.fs.exists(p)) { ctx.err(`A subdirectory or file ${p} already exists.\n`); code = 1; } else ctx.fs.mkdir(p, { parents: true }); }
  return code;
}, b);
define(CMD, 'type', (ctx) => {
  const { rest } = cmdArgs(ctx); if (!rest.length) return nope(ctx, SYNTAX);
  let code = 0;
  for (const p of rest.flatMap((x) => ctx.glob(x))) { if (/^nul$/i.test(p)) continue; if (!ctx.fs.isFile(p)) { code = nope(ctx, ctx.fs.isDir(p) ? 'Access is denied.' : NOFILE); continue; } ctx.out((rest.length > 1 ? `\n${p}\n\n\n` : '') + ctx.fs.read(p)); }
  return code;
}, b);
define(CMD, 'echo', (ctx) => ctx.out(ctx.raw.trim() === '' ? 'ECHO is on.\n' : ctx.raw.replace(/\s+$/, ctx.std.tty ? '' : ' ').replace(/\^(.)/g, '$1') + '\n'), b);
define(CMD, 'echo.', (ctx) => ctx.out('\n'), b);
define(CMD, 'rem', () => 0, b);
define(CMD, ['del', 'erase'], async (ctx) => {
  const { rest } = cmdArgs(ctx); if (!rest.length) return nope(ctx, SYNTAX);
  const list = rest.flatMap((x) => { const g = ctx.glob(x); return g.length ? g : [x]; });
  const files = list.flatMap((p) => (ctx.fs.isDir(p) ? ctx.fs.list(p).map((k) => p + '\\' + k).filter((k) => ctx.fs.isFile(k)) : [p]));
  if (files.length && list.some((p) => ctx.fs.isDir(p)) && !/^y/i.test(await ctx.ask(`${toWindows(ctx.fs.abs(list[0]))}\\*, Are you sure (Y/N)? `))) return 0;
  return removePaths(ctx, files, { fail: (p) => ctx.err(`Could Not Find ${toWindows(ctx.fs.abs(p))}\n`) }) && 0;
}, b);
define(CMD, ['rmdir', 'rd'], async (ctx) => {
  const { flags, rest } = cmdArgs(ctx); if (!rest.length) return nope(ctx, SYNTAX);
  for (const p of rest) {
    if (!ctx.fs.exists(p)) return nope(ctx, NOFILE);
    if (ctx.fs.isFile(p)) return nope(ctx, 'The directory name is invalid.');
    if (!flags.has('s')) { if (Object.keys(ctx.fs.node(p).kids).length) return nope(ctx, 'The directory is not empty.'); } else if (!flags.has('q') && !ctx.shell.safety && !/^y/i.test(await ctx.ask(`${p}, Are you sure (Y/N)? `))) continue;
    await removePaths(ctx, [p], { recursive: flags.has('s'), dirOk: true, fail: () => ctx.err('The process cannot access the file because it is being used by another process.\n') });
  }
}, b);
const cmdTransfer = (op, word) => async (ctx) => {
  const { flags, rest } = cmdArgs(ctx); if (!rest.length) return nope(ctx, SYNTAX);
  const to = rest.length > 1 ? rest.pop() : '.', from = rest.flatMap((x) => ctx.glob(x));
  const list = op === 'copy' ? from.flatMap((p) => (ctx.fs.isDir(p) ? ctx.fs.list(p).map((k) => p + '\\' + k).filter((k) => ctx.fs.isFile(k)) : [p])) : from;
  if (!list.length || list.some((p) => !ctx.fs.exists(p))) return nope(ctx, NOFILE);
  let n = 0;
  const code = await transfer(ctx, op, list, to, { recursive: op === 'move', force: flags.has('y'), done: () => n++, fail: (p, c) => ctx.err((c === 'SAME' ? 'The file cannot be copied onto itself.' : NOPATH) + '\n') });
  ctx.out(`${String(n).padStart(9)} ${op === 'move' && ctx.fs.isDir(to) && n === 1 && list.length === 1 && !ctx.fs.isFile(to) ? 'file(s)' : 'file(s)'} ${word}.\n`);
  return code;
};
define(CMD, 'copy', cmdTransfer('copy', 'copied'), b);
define(CMD, 'move', cmdTransfer('move', 'moved'), b);
define(CMD, 'xcopy', (ctx) => {
  const { flags, rest } = cmdArgs(ctx); if (rest.length < 2) return nope(ctx, 'Invalid number of parameters');
  const files = filesUnder(ctx, [rest[0]]).filter((f) => flags.has('s') || flags.has('e') || !f.path.slice(ctx.fs.abs(rest[0]).length + 1).includes('/'));
  for (const f of files) { const p = join(ctx.fs.abs(rest[1]), f.path.slice(ctx.fs.abs(rest[0]).length)); ctx.world.fs.mkdir(dirname(p), { parents: true }); ctx.world.fs.write(p, f.text); ctx.out(toWindows(f.path) + '\n'); }
  ctx.out(`${files.length} File(s) copied\n`);
});
define(CMD, ['ren', 'rename'], (ctx) => {
  const { rest } = cmdArgs(ctx); if (rest.length < 2 || /[\\/]/.test(rest[1])) return nope(ctx, SYNTAX);
  if (!ctx.fs.exists(rest[0])) return nope(ctx, NOFILE);
  const to = join(dirname(ctx.fs.abs(rest[0])), rest[1]);
  if (ctx.world.fs.exists(to)) return nope(ctx, 'A duplicate file name exists, or the file\ncannot be found.');
  ctx.fs.move(rest[0], toWindows(to));
}, b);
define(['ps', 'cmd'], 'tree', (ctx) => {
  const { flags, rest } = cmdArgs(ctx), at = rest[0] ?? '.';
  if (!ctx.fs.isDir(at)) return nope(ctx, `Invalid path - ${at}`);
  ctx.fs.list(at);
  const { out } = treeLines({ ...ctx, c: { blue: String, green: String, red: String } }, at, { all: false, files: flags.has('f'), ascii: true });
  ctx.out(`Folder PATH listing\nVolume serial number is 5A1E-0C0D\n${rest[0] ? toWindows(ctx.fs.abs(at)).toUpperCase() : 'C:.'}\n${out.join('\n')}${out.length ? '\n' : 'No subfolders exist\n\n'}`);
});
const findstr = (ctx) => {
  const { flags, rest } = cmdArgs(ctx), pat = rest.shift(); if (!pat) return nope(ctx, 'FINDSTR: Bad command line');
  const ci = flags.has('i') || flags.has('si') || flags.has('ni'), deep = flags.has('s'), num = flags.has('n');
  const terms = pat.split(' ').map((t) => new RegExp(t.replace(/[+?^${}()|[\]\\]/g, '\\$&'), ci ? 'i' : ''));
  const src = !rest.length ? [{ name: null, text: ctx.stdin ?? '' }] : deep ? filesUnder(ctx, ['.'], (n) => rest.some((r) => new RegExp('^' + r.replace(/\./g, '\\.').replace(/\*/g, '.*') + '$', 'i').test(n))) : rest.flatMap((r) => ctx.glob(r)).filter((f) => ctx.fs.isFile(f)).map((f) => ({ name: f, text: ctx.fs.read(f) }));
  if (rest.length && !src.length) return nope(ctx, `FINDSTR: Cannot open ${rest[0]}`);
  let n = 0;
  for (const f of src) lines(f.text).forEach((l, i) => { if (terms.some((t) => t.test(l)) !== flags.has('v')) { n++; ctx.out((src.length > 1 || deep ? f.name.replace(/\//g, '\\') + ':' : '') + (num ? i + 1 + ':' : '') + l + '\n'); } });
  return n ? 0 : 1;
};
define(['ps', 'cmd'], 'findstr', findstr);
define(CMD, 'find', (ctx) => {
  if (!/"/.test(ctx.raw)) return nope(ctx, 'FIND: Parameter format not correct');
  const pat = /"([^"]*)"/.exec(ctx.raw)[1], { flags, rest } = cmdArgs(ctx), files = rest.filter((r) => r !== pat);
  let hits = 0;
  for (const f of files.length ? files.flatMap((x) => ctx.glob(x)) : [null]) {
    if (f && !ctx.fs.isFile(f)) { ctx.err(`File not found - ${f.toUpperCase()}\n`); return 2; }
    const l = lines(f ? ctx.fs.read(f) : ctx.stdin ?? '').filter((x) => (flags.has('i') ? x.toLowerCase().includes(pat.toLowerCase()) : x.includes(pat)));
    hits += l.length; ctx.out((f ? `\n---------- ${f.toUpperCase()}\n` : '') + (flags.has('c') ? l.length + '\n' : l.map((x) => x + '\n').join('')));
  }
  return hits ? 0 : 1;
});
define(CMD, 'sort', (ctx) => { const { flags, rest } = cmdArgs(ctx), l = lines(rest[0] ? ctx.fs.read(rest[0]) : ctx.stdin ?? '').sort((a, c) => a.localeCompare(c, 'en')); if (flags.has('r')) l.reverse(); ctx.out(l.map((x) => x + '\n').join('')); });
define(CMD, 'more', (ctx) => ctx.out(ctx.args[0] ? ctx.fs.read(ctx.args[0]) : ctx.stdin ?? ''));
define(CMD, 'ver', (ctx) => ctx.out('\nMicrosoft Windows [Version 10.0.26100]\n'), b);
define(CMD, 'date', (ctx) => { const d = new Date(ctx.world.now()); ctx.out(`${ctx.args.length ? '' : 'The current date is: '}${DAYS[d.getDay()]} ${two(d.getMonth() + 1)}/${two(d.getDate())}/${d.getFullYear()}\n`); }, b);
define(CMD, 'time', (ctx) => { const d = new Date(ctx.world.now()); ctx.out(`${ctx.args.length ? '' : 'The current time is: '}${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}\n`); }, b);
define(CMD, 'doskey', (ctx) => { if (/\/history/i.test(ctx.raw)) ctx.out(ctx.shell.history.map((l) => l + '\n').join('')); });
