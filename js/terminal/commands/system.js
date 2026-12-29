// Session, environment, process and archive commands.
import { define, find, names } from '../registry.js';
import { parseArgs, lines, two, closest } from '../../core/util.js';
import { unixDate, table, winDate, modeString } from './format.js';
import { basename, dirname, join } from '../../filesystem/paths.js';
import { toWindows } from '../../filesystem/paths.js';
import { makeFile } from '../../filesystem/vfs.js';

const B = ['bash'], W = ['ps', 'cmd'], ALL = ['bash', 'ps', 'cmd'], builtin = { kind: 'builtin' };

define(B, 'clear', (ctx) => ctx.shell.io.clear());
define(['ps'], ['Clear-Host', 'clear', 'cls'], (ctx) => ctx.shell.io.clear(), builtin);
define(['cmd'], 'cls', (ctx) => ctx.shell.io.clear(), builtin);
define(ALL, 'exit', (ctx) => { ctx.shell.exited = true; ctx.shell.io.exit?.(); return +(ctx.args[0] ?? ctx.shell.last) || 0; }, builtin);
define(B, 'history', (ctx) => {
  if (ctx.args[0] === '-c') { ctx.shell.history.length = 0; return; }
  const h = ctx.shell.history, n = +(ctx.args[0] ?? h.length);
  ctx.out(h.map((l, i) => `${String(i + 1).padStart(5)}  ${l}\n`).slice(-n).join(''));
}, builtin);
define(B, 'whoami', (ctx) => ctx.out(ctx.user + '\n'));
define(W, 'whoami', (ctx) => ctx.out(`${ctx.machine.hostname}\\${ctx.user}\n`));
define(ALL, 'hostname', (ctx) => ctx.out((ctx.win ? ctx.machine.hostname.toUpperCase() : ctx.machine.hostname) + '\n'));
define(B, 'id', (ctx) => ctx.out(ctx.user === 'root' ? 'uid=0(root) gid=0(root) groups=0(root)\n' : `uid=1000(${ctx.user}) gid=1000(${ctx.user}) groups=1000(${ctx.user}),27(sudo)\n`));
define(B, 'uname', (ctx) => ctx.out(ctx.args[0]?.includes('a') ? 'Linux questbox 6.8.0-sim #1 SMP x86_64 GNU/Linux\n' : ctx.args[0]?.includes('r') ? '6.8.0-sim\n' : 'Linux\n'));
define(B, 'date', (ctx) => {
  const f = ctx.args[0], d = new Date(ctx.world.now());
  if (f?.startsWith('+')) ctx.out(f.slice(1).replace(/%([YmdHMSFT])/g, (_, k) => ({ Y: d.getFullYear(), m: two(d.getMonth() + 1), d: two(d.getDate()), H: two(d.getHours()), M: two(d.getMinutes()), S: two(d.getSeconds()), F: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, T: `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}` }[k])) + '\n');
  else ctx.out(unixDate(ctx.world.now()) + '\n');
});
define(B, 'sleep', async (ctx) => { await ctx.wait(Math.min(+ctx.args[0] || 0, 30) * 1000); });
define(B, 'true', () => 0, builtin);
define(B, 'false', () => 1, builtin);

function test(ctx) {
  let a = [...ctx.args];
  if (ctx.name === '[') { if (a.at(-1) !== ']') { ctx.err("bash: [: missing `]'\n"); return 2; } a.pop(); }
  let neg = false; if (a[0] === '!') { neg = true; a.shift(); }
  const fs = ctx.fs; let r;
  if (a.length === 2) { const n = fs.node(a[1]); r = { '-e': !!n, '-f': n?.t === 'f', '-d': n?.t === 'd', '-s': n?.t === 'f' && !!n.data, '-x': !!n && fs.can(n, 'x'), '-r': !!n && fs.can(n, 'r'), '-w': !!n && fs.can(n, 'w'), '-n': !!a[1], '-z': !a[1] }[a[0]]; }
  else if (a.length === 3) { const [x, o, y] = a; r = { '=': x === y, '==': x === y, '!=': x !== y, '-eq': +x === +y, '-ne': +x !== +y, '-gt': +x > +y, '-lt': +x < +y, '-ge': +x >= +y, '-le': +x <= +y }[o]; }
  else r = !!a[0];
  return !!r === neg ? 1 : 0;
}
define(B, ['test', '['], test, builtin);

// --- finding commands ---
define(B, 'type', (ctx) => {
  let code = 0;
  for (const n of ctx.args) {
    const c = find('bash', n), at = ctx.shell.locate(n);
    if (ctx.shell.aliases[n]) ctx.out(`${n} is aliased to \`${ctx.shell.aliases[n]}'\n`);
    else if (c?.kind === 'builtin') ctx.out(`${n} is a shell builtin\n`);
    else if (at) ctx.out(`${n} is ${at}\n`);
    else { ctx.err(`bash: type: ${n}: not found\n`); code = 1; }
  }
  return code;
}, builtin);
define(B, 'which', (ctx) => {
  let code = 0;
  for (const n of ctx.args) { const at = ctx.shell.locate(n); if (at) ctx.out(at + '\n'); else code = 1; }
  return code;
});
const winPath = (n) => ({ git: 'C:\\Program Files\\Git\\cmd\\git.exe', node: 'C:\\Program Files\\nodejs\\node.exe', npm: 'C:\\Program Files\\nodejs\\npm.cmd', npx: 'C:\\Program Files\\nodejs\\npx.cmd', code: 'C:\\Users\\learner\\AppData\\Local\\Programs\\Microsoft VS Code\\bin\\code.cmd' }[n] ?? `C:\\Windows\\System32\\${n}.exe`);
const where = (ctx) => {
  const n = ctx.args[0]?.replace(/\.exe$/, '');
  if (!n) { ctx.err('Give a program name, such as: where git\n'); return 2; }
  if (find('cmd', n)?.kind !== 'program') { ctx.err('INFO: Could not find files for the given pattern(s).\n'); return 1; }
  ctx.out(winPath(n) + '\n');
};
define(['cmd'], 'where', where);
define(['ps'], 'where.exe', where);
define(['ps'], ['Get-Command', 'gcm'], (ctx) => {
  const q = ctx.args.find((a) => !a.startsWith('-'));
  const all = names('ps').map((n) => find('ps', n)).filter((c, i, l) => l.indexOf(c) === i);
  const hits = q ? names('ps').filter((n) => new RegExp('^' + q.replace(/\*/g, '.*') + '$', 'i').test(n)).map((n) => find('ps', n)) : all.filter((c) => c.kind === 'cmdlet').slice(0, 20);
  if (!hits.length) { ctx.err(`Get-Command: The term '${q}' is not recognized as a name of a cmdlet, function, script file, or executable program.\n`); return 1; }
  ctx.out('\n' + table([['CommandType', 'Name', 'Source'], ['-----------', '----', '------'], ...hits.map((c) => [c.kind === 'program' ? 'Application' : c.alias ? 'Alias' : c.kind === 'cmdlet' ? 'Cmdlet' : 'Function', c.alias ? `${c.name} -> ${c.alias}` : c.kind === 'program' ? c.name + '.exe' : c.name, c.kind === 'program' ? winPath(c.name) : ''])], [], 5) + '\n');
});

// --- environment ---
define(B, 'env', (ctx) => ctx.out(Object.entries(ctx.env).map(([k, v]) => `${k}=${v}\n`).join('')));
define(B, 'printenv', (ctx) => { if (!ctx.args[0]) { ctx.out(Object.entries(ctx.env).map(([k, v]) => `${k}=${v}\n`).join('')); return; } if (!(ctx.args[0] in ctx.env)) return 1; ctx.out(ctx.env[ctx.args[0]] + '\n'); }, builtin);
define(B, 'export', (ctx) => {
  if (!ctx.args.length || ctx.args[0] === '-p') { ctx.out(Object.entries(ctx.shell.env).map(([k, v]) => `declare -x ${k}="${v}"\n`).join('')); return; }
  for (const a of ctx.args) {
    const i = a.indexOf('='), k = i < 0 ? a : a.slice(0, i);
    if (!/^[A-Za-z_]\w*$/.test(k)) { ctx.err(`bash: export: \`${a}': not a valid identifier\n`); return 1; }
    ctx.shell.env[k] = i < 0 ? ctx.shell.vars[k] ?? '' : a.slice(i + 1);
    delete ctx.shell.vars[k];
  }
}, builtin);
define(B, 'unset', (ctx) => { for (const k of ctx.args) { delete ctx.shell.env[k]; delete ctx.shell.vars[k]; } }, builtin);
define(B, 'alias', (ctx) => {
  const al = ctx.shell.aliases;
  if (!ctx.args.length) { ctx.out(Object.entries(al).map(([k, v]) => `alias ${k}='${v}'\n`).join('')); return; }
  for (const a of ctx.args) { const i = a.indexOf('='); if (i > 0) al[a.slice(0, i)] = a.slice(i + 1); else if (al[a]) ctx.out(`alias ${a}='${al[a]}'\n`); else { ctx.err(`bash: alias: ${a}: not found\n`); return 1; } }
}, builtin);
define(B, 'unalias', (ctx) => { for (const a of ctx.args) delete ctx.shell.aliases[a]; }, builtin);
define(['cmd'], 'set', (ctx) => {
  const m = /^([^=]+)=(.*)$/.exec(ctx.raw);
  if (m) { if (m[2]) ctx.shell.env[m[1]] = m[2]; else delete ctx.shell.env[m[1]]; return; }
  const vals = { COMPUTERNAME: 'QUESTBOX', PATH: ctx.shell.winEnv('path'), USERNAME: ctx.user, USERPROFILE: toWindows(ctx.machine.home), ...Object.fromEntries(Object.entries(ctx.shell.env).filter(([k]) => !['HOME', 'USER', 'PATH', 'SHELL', 'LANG', 'EDITOR'].includes(k))) };
  const hit = Object.entries(vals).filter(([k]) => k.toLowerCase().startsWith(ctx.raw.trim().toLowerCase()));
  if (!hit.length) { ctx.err(`Environment variable ${ctx.raw.trim()} not defined\n`); return 1; }
  ctx.out(hit.map(([k, v]) => `${k}=${v}\n`).join(''));
}, builtin);

// --- scripts ---
define(B, ['source', '.'], async (ctx) => {
  if (!ctx.args[0]) { ctx.err('bash: source: filename argument required\n'); return 2; }
  const text = ctx.fs.read(ctx.args[0]), { parse } = await import('../parser.js');
  let ast; try { ast = parse(text); } catch (e) { ctx.err(`bash: ${ctx.args[0]}: ${e.message}\n`); return 2; }
  if (ast.incomplete) { ctx.err(`bash: ${ctx.args[0]}: unexpected end of file\n`); return 2; }
  return ctx.shell.exec(ast, text, ctx.std);
}, builtin);
define(B, ['bash', 'sh'], (ctx) => {
  if (ctx.args[0] === '-c') return ctx.shell.script(ctx.args[1] ?? '', ctx.std, ctx.args.slice(2));
  if (!ctx.args[0]) { ctx.out('You are already in a Bash shell.\n'); return 0; }
  if (!ctx.fs.isFile(ctx.args[0])) { ctx.err(`bash: ${ctx.args[0]}: No such file or directory\n`); return 127; }
  return ctx.shell.script(ctx.fs.read(ctx.args[0]), ctx.std, ctx.args.slice(1));
});
define(B, 'sudo', (ctx) => {
  if (!ctx.args.length) { ctx.err('usage: sudo command\n'); return 1; }
  if (find('bash', ctx.args[0])?.kind === 'builtin' && ctx.args[0] !== 'echo') { ctx.err(`sudo: ${ctx.args[0]}: command not found\n`); return 1; }
  return ctx.run(ctx.args, { user: 'root' });
});

// --- processes ---
const shellProc = (ctx) => ({ pid: 3920, name: ctx.win ? (ctx.profile === 'ps' ? 'pwsh' : 'cmd') : 'bash', cmd: 'bash', user: ctx.machine.user, start: ctx.world.now() - 6e5 });
const allProcs = (ctx) => [...ctx.machine.procs, shellProc(ctx)].sort((a, b) => a.pid - b.pid);
const clock = (t) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
define(B, 'ps', (ctx) => {
  const a = ctx.args.join(''), full = /a|e/.test(a) && /x|e|A/.test(a);
  const list = allProcs(ctx).filter((p) => full || p.user === ctx.user);
  if (/u/.test(a)) ctx.out(table([['USER', 'PID', '%CPU', '%MEM', 'START', 'COMMAND'], ...list.map((p) => [p.user, p.pid, p.port ? '1.2' : '0.0', p.port ? '1.8' : '0.1', clock(p.start), p.cmd])], [1, 2, 3], 1));
  else if (/f/.test(a)) ctx.out(table([['UID', 'PID', 'STIME', 'CMD'], ...list.map((p) => [p.user, p.pid, clock(p.start), p.cmd])], [1], 1));
  else ctx.out(table([['PID', 'TTY', 'TIME', 'CMD'], ...list.map((p) => [p.pid, full && p.user === 'root' ? '?' : 'pts/0', '00:00:00', full ? p.cmd : p.name])], [0], 1));
});
define(B, 'kill', (ctx) => {
  const targets = ctx.args.filter((a) => !a.startsWith('-'));
  if (!targets.length) { ctx.err('kill: usage: kill [-s sigspec | -n signum | -sigspec] pid | jobspec ... or kill -l [sigspec]\n'); return 2; }
  let code = 0;
  for (const t of targets) {
    const pid = t.startsWith('%') ? ctx.shell.jobs.find((j) => j.n === +t.slice(1))?.pid : +t;
    const p = ctx.machine.procs.find((x) => x.pid === pid);
    if (Number.isNaN(pid)) { ctx.err(`bash: kill: ${t}: arguments must be process or job IDs\n`); code = 1; } else if (!p) { ctx.err(`bash: kill: (${t}) - No such process\n`); code = 1; } else if (p.user !== ctx.user && ctx.user !== 'root') { ctx.err(`bash: kill: (${t}) - Operation not permitted\n`); code = 1; } else ctx.world.kill(pid);
  }
  return code;
}, builtin);
define(B, 'jobs', (ctx) => {
  const alive = ctx.shell.jobs.filter((j) => ctx.machine.procs.some((p) => p.pid === j.pid));
  ctx.out(ctx.shell.jobs.map((j) => `[${j.n}]${j === ctx.shell.jobs.at(-1) ? '+' : '-'}  ${alive.includes(j) ? 'Running   ' : 'Terminated'}              ${j.line}${alive.includes(j) ? ' &' : ''}\n`).join(''));
  ctx.shell.jobs = alive;
}, builtin);
define(B, 'fg', (ctx) => {
  const j = ctx.args[0] ? ctx.shell.jobs.find((x) => x.n === +ctx.args[0].replace('%', '')) : ctx.shell.jobs.at(-1);
  const p = j && ctx.machine.procs.find((x) => x.pid === j.pid);
  if (!p) { ctx.err('bash: fg: current: no such job\n'); return 1; }
  ctx.out(j.line + '\n');
  ctx.shell.jobs = ctx.shell.jobs.filter((x) => x !== j);
  if (ctx.shell.io.headless) return 0;
  p.fg = true;
  return new Promise((done) => {
    const off = ctx.world.events.on('proc', (e) => { if (e.op === 'stop' && e.proc.pid === p.pid) { off(); ctx.shell.onInterrupt = null; done(143); } });
    ctx.shell.onInterrupt = () => { off(); ctx.shell.io.write('^C\n'); ctx.world.kill(p.pid); done(130); };
  });
}, builtin);

const winProcs = (ctx) => [{ pid: 4, name: 'System' }, { pid: 1180, name: 'explorer' }, ...allProcs(ctx).filter((p) => p.user !== 'root')];
define(W, 'tasklist', (ctx) => {
  const f = /findstr|imagename eq (\S+)/i.exec(ctx.raw), pid = /pid eq (\d+)/i.exec(ctx.raw);
  const l = winProcs(ctx).filter((p) => (!pid || p.pid === +pid[1]) && (!f?.[1] || p.name + '.exe' === f[1].replace(/"/g, '').toLowerCase()));
  if (!l.length) { ctx.out('INFO: No tasks are running which match the specified criteria.\n'); return; }
  ctx.out('\nImage Name                     PID Session Name        Session#    Mem Usage\n========================= ======== ================ =========== ============\n' + l.map((p) => `${(p.name + (p.name === 'System' ? '' : '.exe')).padEnd(25)} ${String(p.pid).padStart(8)} Console                    1 ${String((p.port ? 48 : 12) + ',' + String(p.pid).slice(-3).padStart(3, '0')).padStart(10)} K\n`).join(''));
});
define(W, 'taskkill', (ctx) => {
  const pid = +/\/pid\s+(\d+)/i.exec(ctx.raw)?.[1], im = /\/im\s+(\S+)/i.exec(ctx.raw)?.[1]?.replace(/"/g, '');
  const l = ctx.machine.procs.filter((p) => p.user !== 'root' && (p.pid === pid || (im && (p.name + '.exe').toLowerCase() === im.toLowerCase())));
  if (!pid && !im) { ctx.err('ERROR: Invalid syntax. Neither /FI nor /PID nor /IM were specified.\nType "TASKKILL /?" for usage.\n'); return 1; }
  if (!l.length) { ctx.err(`ERROR: The process "${pid || im}" not found.\n`); return 128; }
  for (const p of l) { ctx.world.kill(p.pid); ctx.out(/\/f/i.test(ctx.raw) ? `SUCCESS: The process with PID ${p.pid} has been terminated.\n` : `SUCCESS: Sent termination signal to the process with PID ${p.pid}.\n`); }
});
define(['ps'], ['Get-Process', 'gps', 'ps'], (ctx) => ctx.out('\n' + table([['NPM(K)', 'PM(M)', 'WS(M)', 'CPU(s)', 'Id', 'ProcessName'], ['------', '-----', '-----', '------', '--', '-----------'], ...winProcs(ctx).filter((p) => !ctx.args.length || ctx.args.at(-1) === p.name || +ctx.args.at(-1) === p.pid).map((p) => [12, '18.40', '42.10', '0.52', p.pid, p.name])], [0, 1, 2, 3, 4], 3) + '\n'), { kind: 'cmdlet' });
define(['ps'], ['Stop-Process', 'spps', 'kill'], (ctx) => {
  const a = ctx.args.filter((x) => !/^-(id|force|name)$/i.test(x)), byName = ctx.args.some((x) => /^-name$/i.test(x));
  let code = 0;
  for (const t of a) {
    const l = ctx.machine.procs.filter((p) => p.user !== 'root' && (byName ? p.name === t : p.pid === +t));
    if (!l.length) { ctx.err(byName ? `Stop-Process: Cannot find a process with the name "${t}".\n` : `Stop-Process: Cannot find a process with the process identifier ${t}.\n`); code = 1; }
    l.forEach((p) => ctx.world.kill(p.pid));
  }
  return code;
}, { kind: 'cmdlet' });

// --- archives: a zip file really holds the files that went into it ---
const MARK = 'PK\u0003\u0004';
function pack(ctx, target, sources, junkRoot) {
  const files = {};
  for (const s of sources) {
    const base = ctx.fs.abs(s);
    ctx.world.fs.walk(base, (p, n) => { const rel = junkRoot || base === ctx.shell.cwd ? p.slice(dirname(base).length === 1 ? 1 : dirname(base).length + 1) : (s.replace(/\\/g, '/').replace(/\/$/, '') + p.slice(base.length)); files[n.t === 'd' ? rel + '/' : rel] = n.t === 'd' ? null : n.data; });
  }
  ctx.fs.write(target, MARK + JSON.stringify(files));
  return files;
}
const unpack = (data) => { try { return data.startsWith(MARK) ? JSON.parse(data.slice(4)) : null; } catch { return null; } };
define(B, 'zip', (ctx) => {
  const { flags, rest } = parseArgs(ctx.args, { takes: ['x'] });
  let [target, ...src] = rest;
  if (!target || !src.length) { ctx.err('zip error: Nothing to do! (give a name for the archive, then the files)\n'); return 12; }
  if (!target.endsWith('.zip')) target += '.zip';
  const missing = src.filter((s) => !ctx.fs.exists(s));
  if (missing.length) { ctx.err(`\tzip warning: name not matched: ${missing[0]}\n\nzip error: Nothing to do! (${target})\n`); return 12; }
  const files = pack(ctx, target, src);
  if (!flags.r) for (const k of Object.keys(files)) if (src.every((s) => s !== k && s.replace(/\/?$/, '/') !== k)) delete files[k];
  ctx.fs.write(target, MARK + JSON.stringify(files));
  ctx.out(Object.entries(files).map(([k, v]) => `  adding: ${k} ${v ? '(deflated 40%)' : '(stored 0%)'}\n`).join(''));
});
define(B, 'unzip', async (ctx) => {
  const { flags, rest } = parseArgs(ctx.args, { takes: ['d'] });
  const name = rest[0] && (ctx.fs.exists(rest[0]) ? rest[0] : rest[0] + '.zip');
  if (!name || !ctx.fs.isFile(name)) { ctx.err(`unzip:  cannot find or open ${rest[0] ?? ''}, ${rest[0] ?? ''}.zip or ${rest[0] ?? ''}.ZIP.\n`); return 9; }
  const files = unpack(ctx.fs.read(name));
  if (!files) { ctx.err(`Archive:  ${name}\n  End-of-central-directory signature not found. This is not a zip file.\n`); return 9; }
  ctx.out(`Archive:  ${name}\n`);
  if (flags.l) { ctx.out(Object.entries(files).map(([k, v]) => `${String((v ?? '').length).padStart(9)}  ${k}\n`).join('')); return; }
  const to = flags.d ?? '.', clash = Object.keys(files).filter((k) => files[k] !== null && ctx.fs.exists(to + '/' + k));
  if (clash.length && !flags.o && !(await ctx.danger(`${clash.length} existing files will be replaced.`))) return 1;
  for (const [k, v] of Object.entries(files)) {
    const p = to + '/' + k;
    if (v === null) ctx.fs.mkdir(p, { parents: true }); else { ctx.fs.mkdir(p.replace(/\/[^/]*$/, ''), { parents: true }); ctx.fs.write(p, v); }
    ctx.out(`${v === null ? '   creating' : '  inflating'}: ${flags.d ? to + '/' : ''}${k}\n`);
  }
});
define(['ps'], 'Compress-Archive', (ctx) => {
  const g = (n) => { const i = ctx.args.findIndex((a) => a.toLowerCase() === n); return i < 0 ? null : ctx.args[i + 1]; }, pos = ctx.args.filter((a, i) => !a.startsWith('-') && !(ctx.args[i - 1] ?? '').startsWith('-'));
  const src = g('-path') ?? pos[0], dst = g('-destinationpath') ?? pos.at(-1);
  if (!src || !ctx.fs.exists(src)) { ctx.err(`Compress-Archive: The path '${src}' either does not exist or is not a valid file system path.\n`); return 1; }
  pack(ctx, dst.endsWith('.zip') ? dst : dst + '.zip', [src], true);
}, { kind: 'cmdlet' });
define(['ps'], 'Expand-Archive', (ctx) => {
  const pos = ctx.args.filter((a) => !a.startsWith('-')), files = unpack(ctx.fs.read(pos[0])), to = pos[1] ?? pos[0].replace(/\.zip$/, '');
  for (const [k, v] of Object.entries(files ?? {})) { const p = to + '/' + k; if (v === null) ctx.fs.mkdir(p, { parents: true }); else { ctx.fs.mkdir(p.replace(/\/[^/]*$/, ''), { parents: true }); ctx.fs.write(p, v); } }
}, { kind: 'cmdlet' });
