// Tools that packages install: vite, eslint, prettier and friends. Each one reads the real project files.
import { join, basename, resolve } from '../filesystem/paths.js';
import { parseArgs, lines, byteLength } from '../core/util.js';
import { scanImports, runNode } from './node.js';
import { findRoot, writeTemplate } from './npm.js';

const project = (ctx) => findRoot(ctx.world.fs, ctx.shell.cwd);
const versionOf = (ctx, name) => { try { return JSON.parse(ctx.world.fs.read(join(project(ctx), 'node_modules', name, 'package.json'))).version; } catch { return '1.0.0'; } };
const sources = (ctx, re) => { const out = [], root = ctx.shell.cwd; ctx.world.fs.walk(root, (p, n) => { if (n.t === 'd') return !/\/(node_modules|\.git|dist)$/.test(p); if (re.test(p)) out.push([p, n.data]); }); return out; };
/** Scripts that index.html loads. */
const entries = (fs, root) => { const html = fs.isFile(join(root, 'index.html')) ? fs.read(join(root, 'index.html')) : ''; return [...html.matchAll(/<script[^>]*src=["']([^"']+)["']/g)].map((m) => join(root, m[1])).filter((p) => !/^https?:/.test(p)); };

async function vite(ctx) {
  const { flags, rest } = parseArgs(ctx.args, { takes: ['port', 'host'] }), sub = rest[0] ?? 'dev', fs = ctx.world.fs, root = ctx.shell.cwd, v = versionOf(ctx, 'vite'), c = ctx.c;
  if (flags.version || flags.v) { ctx.out(`vite/${v} linux-x64 node-v${ctx.machine.node}\n`); return 0; }
  if (sub === 'build') {
    ctx.out(c.cyan(`vite v${v} `) + c.green('building for production...') + '\n');
    await ctx.wait(700);
    if (!fs.isFile(join(root, 'index.html'))) { ctx.err(`${c.red('error during build:')}\nCould not resolve entry module "index.html".\n`); return 1; }
    const all = entries(fs, root), gone = all.find((p) => !fs.isFile(p)), miss = gone ? { s: '/' + gone.slice(root.length + 1), from: join(root, 'index.html') } : all.flatMap((e) => scanImports(fs, e))[0];
    if (miss) { ctx.err(`${c.red('✗ Build failed')}\n${c.red('error during build:')}\n[vite]: Rollup failed to resolve import "${miss.s}" from "${ctx.show(miss.from)}".\nThis is most likely unintended because it can break your application at runtime.\n`); return 1; }
    const marked = sources(ctx, /\/src\/.*\.m?js$/).find(([, t]) => /^(<{7}|>{7}) /m.test(t));
    if (marked) { ctx.err(`${c.red('✗ Build failed')}\n${c.red('error during build:')}\n${ctx.show(marked[0])}: Expression expected\n${marked[1].split('\n').map((l, i) => `${i + 1}: ${l}`).filter((l) => /<{7}|={7}/.test(l)).join('\n')}\n`); return 1; }
    const js = sources(ctx, /\.m?js$/).filter(([p]) => p.includes('/src/') || all.includes(p)), out = join(root, 'dist'), id = (byteLength(js.map((x) => x[1]).join('')) * 7919).toString(36).slice(-6).padStart(6, 'a');
    if (fs.exists(out)) fs.remove(out, { recursive: true });
    fs.plant(out, { 'index.html': fs.read(join(root, 'index.html')).replace(/src=["'][^"']+["']/, `src="/assets/index-${id}.js"`), [`assets/index-${id}.js`]: js.map((x) => x[1].replace(/\s+/g, ' ')).join('') + '\n' });
    const kb = (n) => (n / 1000).toFixed(2) + ' kB';
    ctx.out(`${c.green('✓')} ${js.length + 1} modules transformed.\n${c.dim('dist/')}index.html                 ${kb(byteLength(fs.read(join(out, 'index.html'))))}\n${c.dim('dist/')}${c.cyan(`assets/index-${id}.js`)}      ${kb(byteLength(fs.read(join(out, `assets/index-${id}.js`))))}\n${c.green('✓ built in 412ms')}\n`);
    return 0;
  }
  if (sub !== 'dev' && sub !== 'serve' && sub !== 'preview') { ctx.err(`error: unknown command '${sub}'\n`); return 1; }
  if (sub === 'preview' && !fs.isDir(join(root, 'dist'))) { ctx.err(c.red('error when starting preview server:') + '\nError: The directory "dist" does not exist. Did you build your project?\n'); return 1; }
  const conf = fs.isFile(join(root, 'vite.config.js')) ? fs.read(join(root, 'vite.config.js')) : '', want = +(flags.port ?? /port:\s*(\d+)/.exec(conf)?.[1] ?? (sub === 'preview' ? 4173 : 5173)), strict = flags.strictPort || /strictPort:\s*true/.test(conf);
  let port = want;
  await ctx.wait(500);
  while (ctx.world.onPort(port)) { if (strict) { ctx.err(`${c.red('error when starting dev server:')}\nError: Port ${port} is already in use\n    at Server.onError (node_modules/vite/dist/node/chunks/dep.js)\n`); return 1; } ctx.out(`Port ${port} is in use, trying another one...\n`); port++; }
  const miss = sub === 'preview' ? [] : entries(fs, root).flatMap((e) => scanImports(fs, e));
  ctx.out(`\n  ${c.green(c.bold('VITE') + ` v${v}`)}  ${c.dim('ready in')} 312 ms\n\n  ${c.green('➜')}  ${c.bold('Local')}:   ${c.cyan(`http://localhost:${port}/`)}\n  ${c.dim('➜  Network: use --host to expose')}\n  ${c.dim('➜  press Ctrl+C to stop')}\n`);
  if (miss.length) ctx.err(`${c.yellow('(!) Failed to run dependency scan.')} The following dependencies are imported but could not be resolved:\n\n${miss.map((m) => `  ${m.s} (imported by ${ctx.show(m.from)})`).join('\n')}\n\nAre they installed?\n`);
  return ctx.serve({ name: 'node', cmd: `node ${join(root, 'node_modules/.bin/vite')}`, port, server: { kind: 'static', root: sub === 'preview' ? join(root, 'dist') : root, dev: true, missing: miss.map((m) => m.s) } });
}
const fileServer = (def, banner) => async (ctx) => {
  const { flags, rest } = parseArgs(ctx.args, { takes: ['p', 'l', 'port', 'listen'] }), port = +(flags.p ?? flags.l ?? flags.port ?? def), root = resolve(ctx.shell.cwd, rest[0] ?? '.');
  if (ctx.world.onPort(port)) { ctx.err(`Error: listen EADDRINUSE: address already in use 0.0.0.0:${port}\n`); return 1; }
  ctx.out(banner(port, rest[0] ?? './'));
  return ctx.serve({ name: 'node', cmd: `node ${ctx.name}`, port, server: { kind: 'static', root } });
};
export const BINS = {
  vite,
  'http-server': fileServer(8080, (p, d) => `Starting up http-server, serving ${d}\n\nAvailable on:\n  http://127.0.0.1:${p}\n  http://192.168.1.42:${p}\nHit CTRL-C to stop the server\n`),
  serve: fileServer(3000, (p) => `\n   Serving!\n\n   - Local:    http://localhost:${p}\n   - Network:  http://192.168.1.42:${p}\n\n`),
  nodemon: (ctx) => { const f = ctx.args.find((a) => !a.startsWith('-')) ?? 'index.js'; ctx.out(ctx.c.yellow(`[nodemon] ${versionOf(ctx, 'nodemon')}\n[nodemon] watching path(s): *.*\n[nodemon] starting \`node ${f}\``) + '\n'); return runNode(ctx, f); },
  eslint: (ctx) => {
    const root = project(ctx);
    if (!['eslint.config.js', 'eslint.config.mjs', '.eslintrc.json'].some((f) => ctx.world.fs.exists(join(root, f)))) { ctx.err("\nOops! Something went wrong! :(\n\nESLint: 9.21.0\n\nESLint couldn't find an eslint.config.(js|mjs|cjs) file.\n"); return 2; }
    let n = 0;
    for (const [p, text] of sources(ctx, /\.m?js$/)) { const bad = lines(text).flatMap((l, i) => { const m = /^\s*var\s/.exec(l) ? 'Unexpected var, use let or const instead  no-var' : /\bdebugger\b/.test(l) ? "Unexpected 'debugger' statement  no-debugger" : null; return m ? [`  ${i + 1}:1  error  ${m}`] : []; }); if (bad.length) { n += bad.length; ctx.out(`\n${ctx.show(p)}\n${bad.join('\n')}\n`); } }
    if (n) ctx.out(ctx.c.red(`\n✖ ${n} problem${n === 1 ? '' : 's'} (${n} error${n === 1 ? '' : 's'}, 0 warnings)`) + '\n\n');
    return n ? 1 : 0;
  },
  prettier: (ctx) => {
    const { flags } = parseArgs(ctx.args), tidy = (s) => s.split('\n').map((l) => l.trimEnd()).join('\n').replace(/\n*$/, '\n'); let bad = 0;
    for (const [p, text] of sources(ctx, /\.(m?js|css|html|json|md)$/)) { const t = tidy(text), ok = t === text, name = p.slice(ctx.shell.cwd.length + 1); if (flags.write || flags.w) { if (!ok) ctx.world.fs.write(p, t); ctx.out(`${name} 12ms${ok ? ' (unchanged)' : ''}\n`); } else if (!ok) { bad++; ctx.err(`[warn] ${name}\n`); } }
    if (flags.check) ctx.out(bad ? '[warn] Code style issues found in the above files. Run Prettier with --write to fix.\n' : 'Checking formatting...\nAll matched files use Prettier code style!\n');
    return bad ? 1 : 0;
  },
  vitest: (ctx) => {
    const files = sources(ctx, /\.(test|spec)\.m?js$/); if (!files.length) { ctx.err('No test files found, exiting with code 1\n'); return 1; }
    const miss = files.flatMap(([p]) => scanImports(ctx.world.fs, p))[0], n = files.reduce((k, [, t]) => k + (t.match(/\b(test|it)\(/g) ?? []).length, 0);
    if (miss) { ctx.err(` FAIL  ${ctx.show(miss.from)}\nError: Failed to resolve import "${miss.s}"\n`); return 1; }
    ctx.out(`\n RUN  v${versionOf(ctx, 'vitest')}\n\n${files.map(([p, t]) => ` ✓ ${p.slice(ctx.shell.cwd.length + 1)} (${(t.match(/\b(test|it)\(/g) ?? []).length} tests)`).join('\n')}\n\n Test Files  ${files.length} passed (${files.length})\n      Tests  ${n} passed (${n})\n${ctx.c.dim('(The simulator checks that test files load. It does not run them.)')}\n`); return 0;
  },
  tsc: (ctx) => { if (ctx.args[0] === '--version' || ctx.args[0] === '-v') { ctx.out(`Version ${versionOf(ctx, 'typescript')}\n`); return 0; } ctx.out(ctx.c.dim('The simulator does not check types.') + '\n'); return 0; },
  cowsay: (ctx) => { const t = ctx.args.join(' ') || 'Moo'; ctx.out(` ${'_'.repeat(t.length + 2)}\n< ${t} >\n ${'-'.repeat(t.length + 2)}\n        \\   ^__^\n         \\  (oo)\\_______\n            (__)\\       )\\/\\\n                ||----w |\n                ||     ||\n`); return 0; },
  'create-vite': async (ctx) => {
    const { flags, rest } = parseArgs(ctx.args, { takes: ['template', 't'] }); let name = rest[0], t = flags.template ?? flags.t;
    if (!name) name = (await ctx.ask('Project name: (vite-project) ')).trim() || 'vite-project';
    if (!t) { t = (await ctx.ask('Select a framework, then a variant. The simulator offers: vanilla, react (vanilla) ')).trim() || 'vanilla'; }
    if (!['vanilla', 'react'].includes(t)) { ctx.err(`The simulator has the templates vanilla and react, not ${t}.\n`); return 1; }
    const dir = resolve(ctx.shell.cwd, name);
    if (dir !== ctx.shell.cwd && ctx.world.fs.exists(dir)) { ctx.err(`Target directory "${name}" is not empty.\n`); return 1; }
    ctx.out(`\nScaffolding project in ${ctx.show(dir)}...\n`); writeTemplate(ctx.world.fs, dir, basename(dir), t);
    ctx.out(`\nDone. Now run:\n\n${dir === ctx.shell.cwd ? '' : `  cd ${name}\n`}  npm install\n  npm run dev\n\n`); return 0;
  },
};
for (const n of ['esbuild', 'rollup', 'nanoid']) BINS[n] = (ctx) => { ctx.out(ctx.c.dim(`${n} is installed, but the simulator does not run it on its own.`) + '\n'); return 0; };
