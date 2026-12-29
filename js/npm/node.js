// node: learners' JavaScript is read, never run. We follow imports, print simple messages and open the port in .listen().
import { define } from '../terminal/registry.js';
import { join, dirname, resolve} from '../filesystem/paths.js';

const BUILTIN = ['fs', 'path', 'http', 'https', 'os', 'url', 'util', 'events', 'crypto', 'child_process', 'stream', 'process', 'assert', 'readline', 'zlib', 'net', 'test', 'timers', 'worker_threads', 'module'];
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
export function importsOf(text) {
  const out = [];
  for (const m of code(text).matchAll(/(?:^|[\s;])import\s*(?:[\w*{}\s,$]+?\s*from\s*)?['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)|import\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}
export const packageName = (s) => (s.startsWith('@') ? s.split('/').slice(0, 2).join('/') : s.split('/')[0]);
export function findPackage(fs, from, name) {
  for (let d = from; ; d = dirname(d)) { if (fs.exists(join(d, 'node_modules', name, 'package.json'))) return join(d, 'node_modules', name); if (d === '/') return null; }
}
const findFile = (fs, p) => [p, p + '.js', p + '.mjs', p + '.json', p + '/index.js'].find((x) => fs.isFile(x)) ?? null;
/** Follows local imports and lists everything that cannot be found. */
export function scanImports(fs, entry, { seen = new Set(), missing = [] } = {}) {
  if (seen.has(entry) || !fs.isFile(entry) || entry.includes('/node_modules/')) return missing;
  seen.add(entry);
  for (const s of importsOf(fs.read(entry))) {
    const bare = s.replace(/^node:/, '');
    if (s.startsWith('.') || s.startsWith('/')) { const f = findFile(fs, resolve(dirname(entry), s)); if (f) { if (/\.m?js$/.test(f)) scanImports(fs, f, { seen, missing }); } else missing.push({ s, from: entry, local: true }); } else if (!BUILTIN.includes(bare.split('/')[0]) && !findPackage(fs, dirname(entry), packageName(s))) missing.push({ s: packageName(s), from: entry });
  }
  return missing;
}
/** Text of a plain string or template that only uses known values. */
const literal = (src, vars) => {
  const s = src.trim(); let m;
  if ((m = /^(['"])((?:(?!\1).)*)\1$/.exec(s))) return m[2];
  if ((m = /^`([^`]*)`$/.exec(s))) { let ok = true; const t = m[1].replace(/\$\{([^}]*)\}/g, (_, e) => { const v = literal(e, vars); if (v === null) ok = false; return v; }); return ok ? t : null; }
  if (/^-?\d+(\.\d+)?$/.test(s)) return s;
  if ((m = /^process\.env\.(\w+)(?:\s*(?:\|\||\?\?)\s*(.+))?$/.exec(s))) return vars.env[m[1]] || (m[2] ? literal(m[2], vars) : 'undefined');
  if (/^[\w$]+$/.test(s) && s in vars.known) return vars.known[s];
  if ((m = /^(.+?)\s*\+\s*(.+)$/.exec(s))) { const a = literal(m[1], vars), b = literal(m[2], vars); return a !== null && b !== null ? a + b : null; }
  return null;
};
export async function runNode(ctx, file, { watch } = {}) {
  const fs = ctx.world.fs, full = findFile(fs, resolve(ctx.shell.cwd, ctx.win ? ctx.fs.abs(file) : file));
  const stack = `\n\nNode.js v${ctx.machine.node}\n`;
  if (!full) { ctx.err(`node:internal/modules/cjs/loader:1228\n  throw err;\n  ^\n\nError: Cannot find module '${ctx.show(resolve(ctx.shell.cwd, ctx.win ? ctx.fs.abs(file) : file))}'\n    at Module._resolveFilename (node:internal/modules/cjs/loader:1225:15) {\n  code: 'MODULE_NOT_FOUND',\n  requireStack: []\n}${stack}`); return 1; }
  const text = ctx.fs.read(ctx.show(full)), src = code(text);
  const open = [...src.replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/gs, '""').replace(/\/(?![*/ ])(?:\\.|\[[^\]]*\]|[^/\n])+\/[gimsuy]*/g, '""')], count = (a, b) => open.filter((c) => c === a).length - open.filter((c) => c === b).length;
  for (const [a, b] of ['()', '{}', '[]']) if (count(a, b) !== 0) { const n = text.split('\n').length; ctx.err(`${ctx.show(full)}:${n}\n\n\nSyntaxError: ${count(a, b) > 0 ? (a === '(' ? 'missing ) after argument list' : 'Unexpected end of input') : `Unexpected token '${b}'`}\n    at wrapSafe (node:internal/modules/cjs/loader:1469:18)${stack}`); return 1; }
  const miss = scanImports(fs, full)[0];
  if (miss) { ctx.err(`node:internal/modules/cjs/loader:1228\n  throw err;\n  ^\n\nError: Cannot find module '${miss.s}'\nRequire stack:\n- ${ctx.show(miss.from)}\n    at Module._resolveFilename (node:internal/modules/cjs/loader:1225:15) {\n  code: 'MODULE_NOT_FOUND',\n  requireStack: [ '${ctx.show(miss.from)}' ]\n}${stack}`); return 1; }
  const env = { ...ctx.env };
  if (/dotenv/.test(src) && fs.isFile(join(ctx.shell.cwd, '.env'))) for (const l of fs.read(join(ctx.shell.cwd, '.env')).split('\n')) { const m = /^\s*(\w+)\s*=\s*"?(.*?)"?\s*$/.exec(l); if (m && !(m[1] in env)) env[m[1]] = m[2]; }
  const vars = { env, known: {} };
  for (const m of src.matchAll(/\b(?:const|let|var)\s+([\w$]+)\s*=\s*([^;\n]+)/g)) { const v = literal(m[2], vars); if (v !== null) vars.known[m[1]] = v; }
  const need = /if\s*\(\s*!\s*process\.env\.(\w+)\s*\)[\s{]*throw new Error\((['"`])(.*?)\2\)/.exec(src);
  if (need && !env[need[1]]) { ctx.err(`${ctx.show(full)}\n\nError: ${need[3]}\n    at Object.<anonymous> (${ctx.show(full)})${stack}`); return 1; }
  const listen = /\.listen\(\s*([^,)]+)/.exec(src), port = listen && +(literal(listen[1], vars) ?? 3000), cut = listen ? listen.index : src.length;
  let skipped = 0;
  const print = (from, to) => { for (const m of src.slice(from, to).matchAll(/console\.(log|error)\(((?:[^()'"`]|(['"`])(?:\\.|(?!\3).)*\3|\([^()]*\))*)\)/g)) { const bits = m[2].split(/,(?=(?:[^'"`]*['"`][^'"`]*['"`])*[^'"`]*$)/).map((x) => literal(x, vars)); if (bits.some((b) => b === null)) skipped++; else ctx[m[1] === 'log' ? 'out' : 'err'](bits.join(' ') + '\n'); } };
  print(0, cut);
  if (skipped && ctx.tty) ctx.err(ctx.c.dim('(The simulator reads code without running it, so it cannot print computed values.)') + '\n');
  if (!listen) return 0;
  if (ctx.world.onPort(port)) { ctx.err(`node:events:496\n      throw er; // Unhandled 'error' event\n      ^\n\nError: listen EADDRINUSE: address already in use :::${port}\n    at Server.setupListenHandle [as _listen2] (node:net:1907:16) {\n  code: 'EADDRINUSE',\n  errno: -98,\n  syscall: 'listen',\n  address: '::',\n  port: ${port}\n}${stack}`); return 1; }
  const routes = {};
  for (const m of src.matchAll(/\.get\(\s*(['"`])(.*?)\1[\s\S]*?\bres\.(send|json|end)\(\s*([\s\S]*?)\)\s*;?\s*\}?\s*\)/g)) routes[m[2]] = { json: m[3] === 'json', body: m[3] === 'json' ? m[4].replace(/\s+/g, ' ').replace(/([{,]\s*)(\w+):/g, '$1"$2":').replace(/'/g, '"') : literal(m[4], vars) ?? 'ok' };
  if (!Object.keys(routes).length) { const e = /\.end\(\s*(['"`])(.*?)\1/.exec(src); routes['/'] = { body: e?.[2] ?? 'ok' }; }
  if (!watch) print(cut, src.length); else ctx.out('');
  return ctx.serve({ name: 'node', cmd: `node ${file}`, port, server: { kind: 'app', routes } });
}
define(['bash', 'ps', 'cmd'], 'node', (ctx) => {
  const a = ctx.args[0];
  if (a === '-v' || a === '--version') { ctx.out(`v${ctx.machine.node}\n`); return 0; }
  if (a === '-e' || a === '-p') { const m = /^(?:console\.log\()?\s*(['"`])(.*)\1\s*\)?;?$/.exec(ctx.args[1] ?? ''); if (m) { ctx.out(m[2] + '\n'); return 0; } ctx.err('The simulator can print a plain text here, but does not run other JavaScript.\n'); return 1; }
  if (!a) { ctx.err(`Welcome to Node.js v${ctx.machine.node}.\nThe interactive prompt is not simulated. Run a file instead, such as: node app.js\n`); return 1; }
  const f = ctx.args.find((x) => !x.startsWith('-'));
  if (!f) { ctx.err(`node: bad option: ${a}\n`); return 9; }
  return runNode(ctx, f);
});
