// npm: reads package.json from the filesystem, resolves versions, and writes node_modules and package-lock.json back.
import { define } from '../terminal/registry.js';
import { PACKAGES } from '../data/packages.js';
import { best, satisfies, compare, parseVersion, validRange } from './semver.js';
import { join, dirname, basename } from '../filesystem/paths.js';
import { parseArgs, plural, closest } from '../core/util.js';
import { table } from '../terminal/commands/format.js';
import { sha1 } from '../git/sha1.js';

const json = (o) => JSON.stringify(o, null, 2) + '\n';
export const findRoot = (fs, cwd) => { for (let d = cwd; ; d = dirname(d)) { if (fs.exists(join(d, 'package.json')) || fs.exists(join(d, 'node_modules'))) return d; if (d === '/') return cwd; } };
const cmds = {};
class NpmError extends Error { constructor(rows, code = 1) { super(rows.join('\n')); this.rows = rows; this.code = code; } }
const fail = (...rows) => { throw new NpmError(rows); };

export function writeTemplate(fs, dir, name, kind = 'vanilla') {
  const react = kind === 'react';
  fs.plant(dir, {
    '.gitignore': 'node_modules\ndist\n*.local\n.env\n',
    'index.html': `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <title>${name}</title>\n  </head>\n  <body>\n    <div id="app"></div>\n    <script type="module" src="/src/main.js"></script>\n  </body>\n</html>\n`,
    'package.json': json({ name: name.toLowerCase().replace(/[^a-z0-9-]+/g, '-'), private: true, version: '0.0.0', type: 'module', scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' }, ...(react ? { dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' } } : {}), devDependencies: { vite: '^6.2.0' } }),
    'src/main.js': react ? "import { createRoot } from 'react-dom/client'\nimport './style.css'\n\ncreateRoot(document.querySelector('#app')).render('Hello from React')\n" : "import './style.css'\n\ndocument.querySelector('#app').textContent = 'Hello Vite!'\n",
    'src/style.css': 'body {\n  font-family: system-ui, sans-serif;\n}\n',
  });
}
function readPkg(ctx, root, { need = true } = {}) {
  const p = join(root, 'package.json'), fs = ctx.world.fs;
  if (!fs.isFile(p)) { if (!need) return null; fail('code ENOENT', 'syscall open', `path ${ctx.show(p)}`, 'errno -2', `enoent Could not read package.json: Error: ENOENT: no such file or directory, open '${ctx.show(p)}'`, 'enoent This is related to npm not being able to find a file.', 'enoent'); }
  const text = fs.read(p);
  try { const o = JSON.parse(text); if (typeof o !== 'object' || !o) throw new Error('Expected an object'); return o; } catch (e) { fail('code EJSONPARSE', `path ${ctx.show(p)}`, `JSON.parse ${e.message}`, 'JSON.parse Failed to parse JSON data.', 'JSON.parse Note: package.json must be actual JSON, not just JavaScript.'); }
}
const lookup = (ctx, name, range, by) => {
  if (!ctx.world.net.online || !ctx.world.data.registry.up) fail('code ENOTFOUND', 'syscall getaddrinfo', 'errno ENOTFOUND', `network request to https://registry.npmjs.org/${name} failed, reason: getaddrinfo ENOTFOUND registry.npmjs.org`, 'network This is a problem related to network connectivity.', 'network In most cases you are behind a proxy or have bad network settings.');
  const p = Object.hasOwn(PACKAGES, name) ? PACKAGES[name] : null;
  if (!p) fail('code E404', `404 Not Found - GET https://registry.npmjs.org/${name.replace('/', '%2f')} - Not found`, '404', `404  '${name}@${range || '*'}' is not in this registry.`, '404', '404 Note that you can also install from a', '404 tarball, folder, http url, or git url.');
  if (!validRange(range)) fail('code EINVALIDTAGNAME', `Invalid tag name "${range}" of package "${name}@${range}": Tags may not have any characters that encodeURIComponent encodes.`);
  const v = best(p.v, range === 'latest' ? '*' : range);
  if (!v) fail('code ETARGET', `notarget No matching version found for ${name}@${range}.`, "notarget In most cases you or one of your dependencies are requesting", "notarget a package version that doesn't exist.");
  return { name, version: v, info: p, by };
};
/** Builds the tree npm would place on disk: flat where possible, nested where versions clash. */
function resolveTree(ctx, wanted, lock) {
  const at = {}, queue = [];
  const place = (name, range, parent) => {
    for (let base = parent; ; base = base.includes('/node_modules/') ? base.slice(0, base.lastIndexOf('/node_modules/')) : '') { const key = (base ? base + '/' : '') + 'node_modules/' + name; if (at[key]) { if (satisfies(at[key].version, range)) return; break; } if (!base) break; }
    const rootKey = 'node_modules/' + name, key = !at[rootKey] ? rootKey : `${parent}/node_modules/${name}`;
    const locked = lock?.packages?.[key]?.version, r = locked && satisfies(locked, range) && PACKAGES[name]?.v.includes(locked) ? { name, version: locked, info: PACKAGES[name] } : lookup(ctx, name, range, parent);
    at[key] = { ...r, key }; queue.push(key);
  };
  for (const [name, range] of Object.entries(wanted)) place(name, range, '');
  while (queue.length) { const key = queue.shift(); for (const [n, r] of Object.entries(at[key].info.d ?? {})) place(n, r, key); }
  return at;
}
function checkPeers(at, wanted, pkgName, version) {
  for (const p of Object.values(at)) for (const [n, r] of Object.entries(p.info.peer ?? {})) { const have = at['node_modules/' + n]; if (have && !satisfies(have.version, r)) fail('code ERESOLVE', 'ERESOLVE unable to resolve dependency tree', '', `While resolving: ${pkgName}@${version}`, `Found: ${n}@${have.version}`, 'node_modules/' + n, `  ${n}@"${wanted[n] ?? have.version}" from the root project`, '', 'Could not resolve dependency:', `peer ${n}@"${r}" from ${p.name}@${p.version}`, p.key, `  ${p.name}@"${wanted[p.name] ?? p.version}" from the root project`, '', 'Fix the upstream dependency conflict, or retry', 'this command with --force or --legacy-peer-deps', 'to accept an incorrect (and potentially broken) dependency resolution.'); }
}
export function installed(fs, root) {
  const out = {}, visit = (dir, key) => { const nm = join(dir, 'node_modules'); if (!fs.isDir(nm)) return; for (const n of fs.list(nm)) { if (n.startsWith('.')) continue; for (const name of n.startsWith('@') ? fs.list(join(nm, n)).map((x) => n + '/' + x) : [n]) { try { const k = key + 'node_modules/' + name; out[k] = JSON.parse(fs.read(join(nm, name, 'package.json'))).version; visit(join(nm, name), k + '/'); } catch { /* not a package */ } } } };
  visit(root, ''); return out;
}
/** Makes node_modules match the tree and reports what changed. */
function writeModules(ctx, root, at) {
  const fs = ctx.world.fs, before = installed(fs, root), nm = join(root, 'node_modules'), emit = fs.emit;
  fs.emit = () => {};
  try {
    const keys = Object.keys(at).sort((a, b) => a.length - b.length);
    for (const k of Object.keys(before)) if (!at[k] || at[k].version !== before[k]) { const p = join(root, k); if (fs.exists(p)) { fs.remove(p, { recursive: true }); for (const kk of Object.keys(before)) if (kk !== k && kk.startsWith(k + '/') && at[kk]) at[kk].again = true; } }
    if (!keys.length) { if (fs.exists(nm)) fs.remove(nm, { recursive: true }); } else {
      fs.mkdir(join(nm, '.bin'), { parents: true });
      for (const k of keys) { const p = at[k], dir = join(root, k); if (before[k] === p.version && fs.exists(join(dir, 'package.json')) && !p.again) continue; fs.plant(dir, { 'package.json': json({ name: p.name, version: p.version, description: p.info.about, license: p.info.license, main: 'index.js', ...(p.info.bin ? { bin: Object.fromEntries(p.info.bin.map((b) => [b, 'cli.js'])) } : {}), ...(p.info.script ? { scripts: { postinstall: p.info.script } } : {}), ...(p.info.d ? { dependencies: p.info.d } : {}) }), 'index.js': `// ${p.name} ${p.version} (simulated package)\nmodule.exports = {};\n`, 'README.md': `# ${p.name}\n\n${p.info.about}\n` }); }
      for (const b of fs.list(join(nm, '.bin'))) fs.remove(join(nm, '.bin', b));
      for (const k of keys) if (!k.slice(13).includes('/node_modules/')) for (const b of at[k].info.bin ?? []) fs.write(join(nm, '.bin', b), `#!/usr/bin/env node\n// starts ${at[k].name}\n`, { mode: 0o755 });
    }
  } finally { fs.emit = emit; }
  fs.emit('fs', { op: 'create', path: nm }); ctx.world.emit('npm', { op: 'install', root });
  const k = Object.keys(at), old = Object.keys(before);
  return { added: k.filter((x) => !(x in before)).length, removed: old.filter((x) => !at[x]).length, changed: k.filter((x) => x in before && before[x] !== at[x].version).length, total: k.length };
}
const lockOf = (pkg, at) => ({ name: pkg.name, version: pkg.version, lockfileVersion: 3, requires: true, packages: { '': { name: pkg.name, version: pkg.version, ...(pkg.license ? { license: pkg.license } : {}), ...(pkg.dependencies ? { dependencies: pkg.dependencies } : {}), ...(pkg.devDependencies ? { devDependencies: pkg.devDependencies } : {}) }, ...Object.fromEntries(Object.keys(at).sort().map((k) => [k, { version: at[k].version, resolved: `https://registry.npmjs.org/${at[k].name}/-/${basename(at[k].name)}-${at[k].version}.tgz`, integrity: 'sha1-' + sha1(at[k].name + at[k].version).slice(0, 27) + '=', ...(at[k].info.script ? { hasInstallScript: true } : {}), license: at[k].info.license, ...(at[k].info.d ? { dependencies: at[k].info.d } : {}), ...(at[k].info.bin ? { bin: Object.fromEntries(at[k].info.bin.map((b) => [b, 'cli.js'])) } : {}) }])) } });
const readLock = (fs, root) => { try { return JSON.parse(fs.read(join(root, 'package-lock.json'))); } catch { return null; } };
const report = (ctx, r, at) => {
  const bits = [r.added && `added ${plural(r.added, 'package')}`, r.removed && `removed ${plural(r.removed, 'package')}`, r.changed && `changed ${plural(r.changed, 'package')}`].filter(Boolean), funds = Object.values(at).filter((p) => p.info.fund).length;
  ctx.out(`\n${bits.length ? bits.join(', ') + ', and' : 'up to date,'} audited ${plural(r.total + 1, 'package')} in ${bits.length ? 2 : 1}s\n${funds ? `\n${plural(funds, 'package')} ${funds === 1 ? 'is' : 'are'} looking for funding\n  run \`npm fund\` for details\n` : ''}\nfound ${ctx.c.green('0')} vulnerabilities\n`);
};
const progress = async (ctx) => { for (const s of ['⠋ idealTree', '⠙ idealTree: resolving versions', '⠸ reify: downloading', '⠴ reify: writing node_modules']) { ctx.status(s); await ctx.wait(260); } ctx.status(''); };
const splitSpec = (s) => { const i = s.indexOf('@', 1); return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1)]; };
const sortKeys = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));

cmds.install = async (ctx) => {
  const { flags, rest } = parseArgs(ctx.args, { takes: ['prefix'] }), fs = ctx.world.fs, dev = flags.D || flags['save-dev'], global = flags.g || flags.global;
  if (global) {
    if (!rest.length) fail('code EINVALIDPACKAGENAME', 'Give the name of a package to install globally.');
    if (!ctx.win && ctx.user !== 'root') fail('code EACCES', 'syscall mkdir', `path /usr/local/lib/node_modules/${splitSpec(rest[0])[0]}`, 'errno -13', `Error: EACCES: permission denied, mkdir '/usr/local/lib/node_modules/${splitSpec(rest[0])[0]}'`, 'The operation was rejected by your operating system.', 'It is likely you do not have the permissions to access this file as the current user');
    for (const s of rest) { const [n, r] = splitSpec(s), p = lookup(ctx, n, r); for (const b of p.info.bin ?? []) ctx.machine.globals[b] = { name: n, version: p.version }; }
    await progress(ctx); ctx.out(`\nadded ${plural(rest.length, 'package')} in 1s\n`); return 0;
  }
  const root = findRoot(fs, ctx.shell.cwd), had = fs.exists(join(root, 'package.json')), pkg = readPkg(ctx, root, { need: !rest.length }) ?? {};
  if (!ctx.fs.can(fs.node(root), 'w')) fail('code EACCES', 'syscall open', `path ${ctx.show(root)}`, 'errno -13', 'Your user may not write to this folder.');
  const next = { ...pkg }, lock = readLock(fs, root), wantLock = lock ? { ...lock, packages: { ...lock.packages } } : null, notes = [];
  for (const s of rest) {
    const [name, range] = splitSpec(s), p = lookup(ctx, name, range), save = range && !['latest', '*'].includes(range) && !parseVersion(range) ? range : (flags.E || flags['save-exact'] || (range && parseVersion(range)) ? '' : '^') + p.version;
    const into = dev ? 'devDependencies' : (flags.P || flags['save-prod']) ? 'dependencies' : pkg.devDependencies?.[name] && !pkg.dependencies?.[name] ? 'devDependencies' : 'dependencies', other = into === 'dependencies' ? 'devDependencies' : 'dependencies';
    next[into] = sortKeys({ ...next[into], [name]: save });
    if (next[other]?.[name]) { next[other] = { ...next[other] }; delete next[other][name]; if (!Object.keys(next[other]).length) delete next[other]; }
    if (wantLock) delete wantLock.packages['node_modules/' + name];
  }
  const wanted = { ...next.devDependencies, ...next.dependencies };
  if (flags.omit === 'dev' || flags.production) for (const k of Object.keys(next.devDependencies ?? {})) if (!next.dependencies?.[k]) delete wanted[k];
  const at = resolveTree(ctx, wanted, wantLock);
  if (!flags.force && !flags['legacy-peer-deps']) checkPeers(at, wanted, next.name ?? basename(root), next.version ?? '1.0.0');
  await progress(ctx);
  for (const p of Object.values(at)) if (p.info.old && !fs.exists(join(root, p.key))) notes.push(`npm warn deprecated ${p.name}@${p.version}: ${p.info.old}\n`);
  if (notes.length) ctx.err(notes.join(''));
  if (rest.length) fs.write(join(root, 'package.json'), json(next));
  const r = writeModules(ctx, root, at);
  if (had || rest.length) fs.write(join(root, 'package-lock.json'), json(lockOf({ name: basename(root), ...next }, at)));
  report(ctx, r, at); return 0;
};
cmds.uninstall = async (ctx) => {
  const { flags, rest } = parseArgs(ctx.args), fs = ctx.world.fs, root = findRoot(fs, ctx.shell.cwd);
  if (!rest.length) fail('Must provide a package name to remove');
  if (flags.g) { for (const [b, p] of Object.entries(ctx.machine.globals)) if (rest.includes(p.name)) delete ctx.machine.globals[b]; ctx.out('\nremoved 1 package in 1s\n'); return 0; }
  const pkg = readPkg(ctx, root);
  for (const n of rest) for (const k of ['dependencies', 'devDependencies']) if (pkg[k]?.[n]) { delete pkg[k][n]; if (!Object.keys(pkg[k]).length) delete pkg[k]; }
  const at = resolveTree(ctx, { ...pkg.devDependencies, ...pkg.dependencies }, readLock(fs, root)); await progress(ctx);
  fs.write(join(root, 'package.json'), json(pkg)); const r = writeModules(ctx, root, at); fs.write(join(root, 'package-lock.json'), json(lockOf(pkg, at))); report(ctx, r, at); return 0;
};
cmds.ci = async (ctx) => {
  const fs = ctx.world.fs, root = findRoot(fs, ctx.shell.cwd), pkg = readPkg(ctx, root), lock = readLock(fs, root);
  if (!lock?.packages) fail('code EUSAGE', '', 'The `npm ci` command can only install with an existing package-lock.json or', 'npm-shrinkwrap.json with lockfileVersion >= 1. Run an install with npm@5 or', 'later to generate a package-lock.json file, then try again.');
  const wanted = { ...pkg.devDependencies, ...pkg.dependencies }, off = Object.entries(wanted).filter(([n, r]) => { const v = lock.packages['node_modules/' + n]?.version; return !v || !satisfies(v, r); });
  if (off.length) fail('code EUSAGE', '', '`npm ci` can only install packages when your package.json and package-lock.json or npm-shrinkwrap.json are in sync. Please update your lock file with `npm install` before continuing.', '', ...off.map(([n, r]) => (lock.packages['node_modules/' + n] ? `Invalid: lock file's ${n}@${lock.packages['node_modules/' + n].version} does not satisfy ${n}@${r}` : `Missing: ${n}@${r} from lock file`)));
  const at = resolveTree(ctx, wanted, lock); await progress(ctx);
  if (fs.exists(join(root, 'node_modules'))) fs.remove(join(root, 'node_modules'), { recursive: true });
  report(ctx, writeModules(ctx, root, at), at); return 0;
};
cmds.update = async (ctx) => {
  const { rest } = parseArgs(ctx.args), fs = ctx.world.fs, root = findRoot(fs, ctx.shell.cwd), pkg = readPkg(ctx, root), lock = readLock(fs, root);
  if (lock?.packages) for (const k of Object.keys(lock.packages)) if (!rest.length || rest.some((n) => k === 'node_modules/' + n)) delete lock.packages[k];
  const at = resolveTree(ctx, { ...pkg.devDependencies, ...pkg.dependencies }, rest.length ? lock : null); await progress(ctx);
  const r = writeModules(ctx, root, at); fs.write(join(root, 'package-lock.json'), json(lockOf(pkg, at))); report(ctx, r, at); return 0;
};
cmds.outdated = (ctx) => {
  const fs = ctx.world.fs, root = findRoot(fs, ctx.shell.cwd), pkg = readPkg(ctx, root), have = installed(fs, root), rows = [];
  for (const [n, r] of Object.entries(sortKeys({ ...pkg.devDependencies, ...pkg.dependencies }))) { const p = PACKAGES[n]; if (!p) continue; const cur = have['node_modules/' + n], want = best(p.v, r), last = best(p.v, '*'); if (cur !== last) rows.push([ctx.c.red(n), cur ?? 'MISSING', ctx.c.green(want ?? '-'), ctx.c.blue(last), cur ? 'node_modules/' + n : '-', basename(root)]); }
  if (rows.length) ctx.out(table([['Package', 'Current', 'Wanted', 'Latest', 'Location', 'Depended by'].map((h) => h), ...rows.map((r) => r.map((x) => x.replace(/\x1b\[\d+m/g, '')))], [1, 2, 3]));
  return rows.length ? 1 : 0;
};
cmds.list = (ctx) => {
  const { flags } = parseArgs(ctx.args, { takes: ['depth'] }), fs = ctx.world.fs;
  if (flags.g) { const g = [...new Set(Object.values(ctx.machine.globals).map((p) => `${p.name}@${p.version}`))]; ctx.out(`/usr/local/lib\n${['npm@' + ctx.machine.npm, ...g].map((x, i, l) => `${i === l.length - 1 ? '└──' : '├──'} ${x}`).join('\n')}\n`); return 0; }
  const root = findRoot(fs, ctx.shell.cwd), pkg = readPkg(ctx, root, { need: false }) ?? {}, have = installed(fs, root), want = sortKeys({ ...pkg.devDependencies, ...pkg.dependencies }), bad = [];
  ctx.out(`${pkg.name ? `${pkg.name}@${pkg.version ?? ''} ` : ''}${ctx.show(root)}\n`);
  const names = [...new Set([...Object.keys(want), ...Object.keys(have).filter((k) => !k.slice(13).includes('/node_modules/')).map((k) => k.slice(13)).filter((n) => !want[n] && (!Object.keys(have).some((k) => PACKAGES[k.split('node_modules/').pop()]?.d?.[n])))])].sort(), depth = flags.a || flags.all ? 9 : +(flags.depth ?? 0);
  if (!names.length) { ctx.out('└── (empty)\n'); return 0; }
  const sub = (name, prefix, d, seen) => { const deps = Object.keys(PACKAGES[name]?.d ?? {}).sort(); if (d <= 0 || seen.includes(name)) return; deps.forEach((n, i) => { const last = i === deps.length - 1; ctx.out(`${prefix}${last ? '└──' : '├──'} ${n}@${have[`node_modules/${name}/node_modules/${n}`] ?? have['node_modules/' + n] ?? '?'}\n`); sub(n, prefix + (last ? '    ' : '│   '), d - 1, [...seen, name]); }); };
  names.forEach((n, i) => { const last = i === names.length - 1, v = have['node_modules/' + n], mark = last ? '└──' : '├──'; if (!v) { bad.push(`missing: ${n}@${want[n]}, required by ${pkg.name}@${pkg.version}`); ctx.out(`${mark} ${ctx.c.red('UNMET DEPENDENCY')} ${n}@${want[n]}\n`); } else { ctx.out(`${mark} ${n}@${v}${want[n] ? (satisfies(v, want[n]) ? '' : ' invalid') : ' extraneous'}\n`); sub(n, last ? '    ' : '│   ', depth, []); } });
  if (bad.length) { ctx.err('\n' + ['code ELSPROBLEMS', ...bad].map((l) => `npm error ${l}\n`).join('')); return 1; }
  return 0;
};
cmds.init = async (ctx) => {
  const { flags, rest } = parseArgs(ctx.args.filter((a) => a !== '--'), { takes: ['template'] }), root = ctx.shell.cwd, fs = ctx.world.fs;
  if (rest[0]) { const n = splitSpec(rest[0])[0]; if (!PACKAGES['create-' + n]) fail('code E404', `404 Not Found - GET https://registry.npmjs.org/create-${n} - Not found`); const i = ctx.args.indexOf(rest[0]); return ctx.shell.runBin({ ...ctx, name: 'create-' + n, args: ctx.args.slice(i + 1).filter((a) => a !== '--') }, 'create-' + n); }
  if (!ctx.fs.can(fs.node(root), 'w')) fail('code EACCES', `path ${ctx.show(root)}/package.json`, 'Your user may not write to this folder.');
  const old = readPkg(ctx, root, { need: false }) ?? {}, name = old.name ?? (basename(root).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[._-]+/, '') || 'project'), test = 'echo "Error: no test specified" && exit 1';
  let p = { name, version: '1.0.0', main: 'index.js', scripts: { test }, keywords: [], author: '', license: 'ISC', description: '', ...old };
  if (!flags.y && !flags.yes) {
    ctx.out('This utility will walk you through creating a package.json file.\nIt only covers the most common items, and tries to guess sensible defaults.\n\nPress ^C at any time to quit.\n');
    const ask = async (label, def) => (await ctx.ask(`${label}: ${def ? `(${def}) ` : ''}`)).trim() || def;
    const nm = await ask('package name', p.name), version = await ask('version', p.version), description = await ask('description', ''), main = await ask('entry point', p.main), t = await ask('test command', ''), author = await ask('author', ''), license = await ask('license', p.license);
    p = { name: nm, version, description, main, scripts: { ...p.scripts, test: t || test }, keywords: [], author, license, ...Object.fromEntries(Object.entries(old).filter(([k]) => !['name', 'version', 'description', 'main', 'scripts', 'author', 'license', 'keywords'].includes(k))) };
    ctx.out(`About to write to ${ctx.show(join(root, 'package.json'))}:\n\n${json(p)}\n\n`);
    if (/^n/i.test(await ctx.ask('Is this OK? (yes) '))) { ctx.out('Aborted.\n'); return 1; }
  } else ctx.out(`Wrote to ${ctx.show(join(root, 'package.json'))}:\n\n${json(p)}\n\n`);
  fs.write(join(root, 'package.json'), json(p)); ctx.world.emit('npm', { op: 'init', root }); return 0;
};
const noScript = (ctx, pkg, name) => { const near = closest(name, Object.keys(pkg.scripts ?? {})); fail(`Missing script: "${name}"`, ...(near ? ['', 'Did you mean this?', `  npm run ${near} # run the "${near}" package script`] : []), '', 'To see a list of scripts, run:', '  npm run'); };
cmds.run = async (ctx) => {
  const root = findRoot(ctx.world.fs, ctx.shell.cwd), pkg = readPkg(ctx, root), args = ctx.args.filter((a) => a !== '--' && a !== '--silent'), name = args[0], scripts = pkg.scripts ?? {};
  if (!name) {
    const life = ['test', 'start', 'stop', 'restart'], a = Object.keys(scripts).filter((s) => life.includes(s)), b = Object.keys(scripts).filter((s) => !life.includes(s));
    if (a.length) ctx.out(`Lifecycle scripts included in ${pkg.name}@${pkg.version}:\n${a.map((s) => `  ${s}\n    ${scripts[s]}\n`).join('')}`);
    if (b.length) ctx.out(`${a.length ? '\n' : ''}available via \`npm run\`:\n${b.map((s) => `  ${s}\n    ${scripts[s]}\n`).join('')}`);
    return 0;
  }
  if (!(name in scripts)) { if (name === 'start' && ctx.world.fs.exists(join(root, 'server.js'))) scripts.start = 'node server.js'; else noScript(ctx, pkg, name); }
  const extra = args.slice(1).map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' '), sh = ctx.shell, cwd = sh.cwd;
  for (const s of ['pre' + name, name, 'post' + name]) {
    if (!(s in scripts)) continue;
    const line = scripts[s] + (s === name && extra ? ' ' + extra : ''), saved = { ...sh.env };
    ctx.out(`\n> ${pkg.name}@${pkg.version} ${s}\n> ${line}\n\n`);
    sh.cwd = root; Object.assign(sh.env, { npm_lifecycle_event: s, npm_package_name: pkg.name ?? '', npm_package_version: pkg.version ?? '' });
    let code; try { code = await runScript(ctx, line, join(root, 'node_modules/.bin')); } finally { sh.cwd = cwd; sh.env = saved; }
    if (code === 130 || code === 143) return code;
    if (code) return code;
  }
  return 0;
};
/** npm runs scripts through the system shell, whatever terminal you typed npm in. */
async function runScript(ctx, line, binDir) {
  const { Shell } = await import('../terminal/shell.js'), sh = ctx.shell;
  const child = new Shell(ctx.world, sh.io, { profile: ctx.win ? 'cmd' : 'bash', cwd: sh.cwd, safety: sh.safety, pace: sh.pace });
  Object.assign(child, { user: ctx.user, env: { ...sh.env }, runBin: sh.runBin, jobs: sh.jobs });
  const { parse } = await import('../terminal/parser.js'), ast = parse(line, child.profile.id);
  if (ast.incomplete) { ctx.err('sh: 1: Syntax error: Unterminated quoted string\n'); return 2; }
  Object.defineProperty(child, 'onInterrupt', { get: () => sh.onInterrupt, set: (v) => { sh.onInterrupt = v; } });
  return child.exec(ast, line, { ...ctx.std, sh: true, binDir, words: undefined, raw: undefined });
}
cmds.exec = async (ctx) => {
  const a = [...ctx.args]; let yes = false; while (a[0]?.startsWith('-')) { const f = a.shift(); if (f === '-y' || f === '--yes') yes = true; }
  if (!a.length) { ctx.err('Give npx a command, such as: npx cowsay hello\n'); return 1; }
  const [spec, ...args] = a, [name, range] = splitSpec(spec), root = findRoot(ctx.world.fs, ctx.shell.cwd), sub = { ...ctx, name, args, bg: ctx.bg };
  if (!ctx.world.fs.exists(join(root, 'node_modules/.bin', name)) && !ctx.machine.globals[name]) {
    const owner = PACKAGES[name] ? name : null; if (!owner) lookup(ctx, name, range);
    const p = lookup(ctx, owner, range); if (!p.info.bin) fail('could not determine executable to run');
    if (!yes) { const r = await ctx.ask(`Need to install the following packages:\n${name}@${p.version}\nOk to proceed? (y) `); if (/^n/i.test(r)) { ctx.err('npm error canceled\n'); return 1; } }
    await progress(ctx);
  }
  return ctx.shell.runBin(sub, name);
};
cmds.view = (ctx) => {
  const [name, range] = splitSpec(ctx.args[0] ?? ''), p = lookup(ctx, name, range), field = ctx.args[1], c = ctx.c;
  ctx.world.emit('inspect', { what: 'npm view' });
  if (field === 'version') { ctx.out(p.version + '\n'); return 0; } if (field === 'versions') { ctx.out(`[ ${p.info.v.map((v) => `'${v}'`).join(', ')} ]\n`); return 0; } if (field === 'scripts') { ctx.out(p.info.script ? `{ postinstall: '${p.info.script}' }\n` : ''); return 0; }
  const deps = Object.entries(p.info.d ?? {});
  ctx.out(`\n${c.green(`${name}@${p.version}`)} | ${p.info.license} | deps: ${deps.length || 'none'} | versions: ${p.info.v.length}\n${p.info.about}\nhttps://www.npmjs.com/package/${name}\n${p.info.old ? c.red(`\nDEPRECATED: ${p.info.old}`) + '\n' : ''}${p.info.script ? `\nruns on install: ${p.info.script}\n` : ''}${deps.length ? `\ndependencies:\n${deps.map(([n, r]) => `${n}: ${r}`).join('\n')}\n` : ''}\ndist-tags:\nlatest: ${best(p.info.v, '*')}\n\n`); return 0;
};
cmds.audit = (ctx) => { const root = findRoot(ctx.world.fs, ctx.shell.cwd); if (!readLock(ctx.world.fs, root)) fail('code ENOLOCK', 'audit This command requires an existing lockfile.'); const v = installed(ctx.world.fs, root)['node_modules/lodash']; if (v && compare(v, '4.17.21') < 0) { ctx.out(`# npm audit report\n\nlodash  <4.17.21\nSeverity: high\nCommand Injection in lodash\nfix available via \`npm audit fix\`\nnode_modules/lodash\n\n1 high severity vulnerability\n\nTo address all issues, run:\n  npm audit fix\n`); if (ctx.args[0] === 'fix') return cmds.update({ ...ctx, args: ['lodash'] }); return 1; } ctx.out('found 0 vulnerabilities\n'); return 0; };
cmds.config = (ctx) => { ctx.out(ctx.args[0] === 'get' ? ({ registry: 'https://registry.npmjs.org/', 'init-license': 'ISC' }[ctx.args[1]] ?? 'undefined') + '\n' : '; node version = v' + ctx.machine.node + '\n; npm version = ' + ctx.machine.npm + '\n'); return 0; };
cmds.root = (ctx) => { ctx.out(ctx.show(join(findRoot(ctx.world.fs, ctx.shell.cwd), 'node_modules')) + '\n'); return 0; };
cmds.fund = (ctx) => { ctx.out('The simulator does not list funding links.\n'); return 0; };
cmds.cache = (ctx) => { if (ctx.args[0] === 'clean' && !ctx.args.includes('--force')) { ctx.err('npm error As of npm@5, the npm cache self-heals from corruption issues\nnpm error If you\'re sure you want to delete the entire cache, rerun this command with --force.\n'); return 1; } return 0; };
const ALIASES = { i: 'install', in: 'install', add: 'install', isntall: 'install', un: 'uninstall', rm: 'uninstall', remove: 'uninstall', r: 'uninstall', up: 'update', upgrade: 'update', ls: 'list', la: 'list', 'run-script': 'run', create: 'init', x: 'exec', info: 'view', show: 'view', v: 'view', 'clean-install': 'ci', c: 'config' };

const logLine = (ctx) => `npm error A complete log of this run can be found in: ${ctx.win ? 'C:\\Users\\learner\\AppData\\Local\\npm-cache\\_logs' : '/home/learner/.npm/_logs'}\n`;
const guard = async (ctx, fn) => { try { return await fn(ctx); } catch (e) { if (!(e instanceof NpmError)) throw e; ctx.status(''); ctx.err(e.rows.map((r) => `npm error${r ? ' ' + r : ''}\n`).join('') + logLine(ctx)); return e.code; } };
define(['bash', 'ps', 'cmd'], 'npm', (ctx) => {
  const [sub, ...args] = ctx.args;
  if (sub === '-v' || sub === '--version') { ctx.out(ctx.machine.npm + '\n'); return 0; }
  if (!sub || sub === 'help' || sub === '--help' || sub === '-h') { ctx.out(`npm <command>\n\nUsage:\n\nnpm install        install all the dependencies in your project\nnpm install <foo>  add the <foo> dependency to your project\nnpm test           run this project's tests\nnpm run <foo>      run the script named <foo>\nnpm help <term>    search for help on <term>\n\nAll commands:\n\n    ${Object.keys(cmds).sort().join(', ')}\n\nnpm@${ctx.machine.npm}\n`); return sub ? 0 : 1; }
  if (['start', 'test', 'stop', 't', 'tst'].includes(sub)) return guard({ ...ctx, args: [sub[0] === 't' ? 'test' : sub, ...args] }, cmds.run);
  const name = ALIASES[sub] ?? sub;
  if (!cmds[name]) { const near = closest(sub, [...Object.keys(cmds), 'start', 'test']); const script = readPkgQuiet(ctx)?.scripts?.[sub]; ctx.err(`Unknown command: "${sub}"\n\n${script ? `Did you mean this?\n  npm run ${sub} # run the "${sub}" package script\n` : near ? `Did you mean this?\n  npm ${near}\n` : ''}\nTo see a list of supported npm commands, run:\n  npm help\n`); return 1; }
  return guard({ ...ctx, args }, cmds[name]);
});
const readPkgQuiet = (ctx) => { try { return JSON.parse(ctx.world.fs.read(join(findRoot(ctx.world.fs, ctx.shell.cwd), 'package.json'))); } catch { return null; } };
define(['bash', 'ps', 'cmd'], 'npx', (ctx) => (ctx.args[0] === '-v' || ctx.args[0] === '--version' ? (ctx.out(ctx.machine.npm + '\n'), 0) : guard(ctx, cmds.exec)));
export const npmCommands = Object.keys(cmds);
