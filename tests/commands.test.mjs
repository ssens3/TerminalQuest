import test from 'node:test';
import assert from 'node:assert/strict';
import { entries, names, find } from '../js/terminal/registry.js';
import { COMMANDS, COMPARE, EQUIVALENTS, byName, CATEGORIES } from '../js/data/commands.js';
import { World } from '../js/core/world.js';
import { demoWorld } from '../js/missions/builder.js';
import { gitCommands } from '../js/git/commands.js';
import { npmCommands } from '../js/npm/npm.js';
import { satisfies, best, compare } from '../js/npm/semver.js';
import { sha1 } from '../js/git/sha1.js';
import { createHash } from 'node:crypto';
import { machine } from './helpers.mjs';

test('every Bash program has a file in PATH', () => {
  const w = new World();
  for (const c of entries('bash')) if (c.kind === 'program') assert.ok(w.fs.exists('/usr/bin/' + c.name), c.name);
});
test('the commands named in the brief exist', () => {
  const bash = 'pwd ls cd clear mkdir touch cat echo rm rmdir cp mv tree history help man exit whoami date find grep head tail sort wc which curl ping ifconfig ip ps kill chmod sudo zip unzip node npm npx git type'.split(' ');
  const ps = 'pwd ls dir cd clear cls mkdir cat type echo rm rmdir cp copy mv move tree history help Get-Command where.exe curl ping ipconfig tasklist taskkill git npm node'.split(' ');
  const cmd = 'cd dir cls mkdir type echo rmdir copy move tree where date sort find curl ping ipconfig tasklist taskkill git npm node help exit whoami'.split(' ');
  for (const [p, list] of [['bash', bash], ['ps', ps], ['cmd', cmd]]) for (const n of list) assert.ok(find(p, n), `${p}: ${n}`);
  for (const n of 'init status add commit log diff branch switch checkout merge remote push pull fetch clone restore reset revert stash show rm mv tag'.split(' ')) assert.ok(gitCommands.includes(n), 'git ' + n);
  for (const n of 'init install uninstall update outdated list run ci exec'.split(' ')) assert.ok(npmCommands.includes(n), 'npm ' + n);
});
test('reference entries are complete and their demos run', async () => {
  for (const c of COMMANDS) {
    for (const k of ['n', 'cat', 'sh', 'd', 'why', 'syn', 'f', 'ex', 'demo', 'err', 'rel', 'use']) assert.ok(c[k] !== undefined, `${c.n} lacks ${k}`);
    assert.ok(CATEGORIES[c.cat], c.n); assert.ok(c.ex.length, c.n + ' has an example');
    for (const r of c.rel) assert.ok(byName(r) || find('bash', r) || find('ps', r) || find('cmd', r), `${c.n} relates to unknown ${r}`);
    const first = c.n.split(' ')[0]; for (const p of c.sh) assert.ok(find(p, first), `${c.n} is not in ${p}`);
    const { world, cwd } = await demoWorld(), m = machine({ world, profile: c.shell ?? 'bash' }); m.sh.cwd = cwd;
    let r; for (const line of c.demo) { r = await m.run(line); assert.ok(!/not found|not recognized|not simulate/.test(r.err), `${c.n}: ${line}: ${r.err}`); }
    if (r) assert.ok(r.all.length || ['cd', 'chmod'].includes(c.n), `${c.n}: demo prints nothing`);
  }
});
test('comparison pages name real commands', () => { for (const c of COMPARE) assert.ok(c.rows.length >= 3 && c.tip); for (const row of EQUIVALENTS) assert.equal(row.length, 4); });
test('the equivalents table really works in each shell', async () => {
  for (const [what, ...cmds] of EQUIVALENTS) for (const [i, profile] of ['bash', 'ps', 'cmd'].entries()) {
    const m = machine({ profile }); m.w.fs.plant('/home/learner', { 'src/x.js': '1\n', 'a/f.txt': '1\n', 'old/f.txt': '1\n', ...(/file|text/i.test(what) && !/Create/.test(what) ? { 'a.txt': 'a word here\n' } : {}) });
    const r = await m.run(cmds[i]); assert.equal(r.code, 0, `${what} (${profile}): ${cmds[i]} → ${r.all}`);
  }
});
test('no two shells silently share Unix-only behaviour', async () => {
  assert.equal((await machine({ profile: 'ps' }).run('ls -la')).code, 1); assert.equal((await machine({ profile: 'cmd' }).run('ls')).code, 9009); assert.equal((await machine({ profile: 'ps' }).run('touch x')).code, 1); assert.equal((await machine().run('dir')).code, 127);
});
test('semver ranges', () => {
  const yes = [['1.2.3', '^1.0.0'], ['1.9.9', '^1.2.3'], ['1.2.9', '~1.2.3'], ['0.2.5', '^0.2.3'], ['2.0.0', '>=1.2.0'], ['1.5.0', '1.x'], ['3.1.0', '^2.0.0 || ^3.0.0'], ['1.2.3', '1.2.3'], ['9.9.9', '*'], ['1.4.0', '>=1.0.0 <2.0.0']];
  const no = [['2.0.0', '^1.0.0'], ['1.3.0', '~1.2.3'], ['0.3.0', '^0.2.3'], ['0.0.4', '^0.0.3'], ['1.2.2', '^1.2.3'], ['2.0.0-beta.1', '^1.0.0'], ['2.0.0-beta.1', '*']];
  for (const [v, r] of yes) assert.ok(satisfies(v, r), `${v} in ${r}`); for (const [v, r] of no) assert.ok(!satisfies(v, r), `${v} not in ${r}`);
  assert.equal(best(['1.0.0', '1.10.0', '1.9.0'], '^1.0.0'), '1.10.0'); assert.ok(compare('1.10.0', '1.9.0') > 0);
});
test('SHA-1 matches a known implementation', () => { for (const s of ['', 'abc', 'é'.repeat(100), 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'x'.repeat(5000)]) assert.equal(sha1(s), createHash('sha1').update(s).digest('hex')); });
test('npm keeps files, lock file and node_modules in step', async () => {
  const m = machine(); await m.all(['mkdir p', 'cd p', 'npm init -y', 'npm install express debug@4']);
  const have = JSON.parse(m.w.fs.read('/home/learner/p/package-lock.json')).packages;
  assert.equal(have['node_modules/debug'].version, '4.4.0'); assert.equal(have['node_modules/express/node_modules/debug'].version, '2.6.9', 'the clashing version is nested');
  assert.ok(m.w.fs.exists('/home/learner/p/node_modules/express/node_modules/debug/package.json'));
  await m.run('npm uninstall express'); assert.ok(!m.w.fs.exists('/home/learner/p/node_modules/express')); assert.ok(!m.w.fs.exists('/home/learner/p/node_modules/cookie'), 'unused packages go too');
  await m.run('rm -rf node_modules'); const r = await m.run('npm list'); assert.match(r.all, /UNMET DEPENDENCY/); assert.equal((await m.run('npm ci')).code, 0); assert.equal((await m.run('npm list')).code, 0);
});
test('cp, mv and rm carry or destroy a repository', async () => {
  const m = machine(); await m.all(['mkdir r', 'cd r', 'git init', 'echo 1 > a', 'git add .', 'git commit -m one', 'cd ..', 'cp -r r copy', 'mv r moved', 'cd copy', 'echo 2 > a', 'git commit -am two']);
  assert.match((await m.run('git log --oneline')).out, /two[\s\S]*one/); assert.doesNotMatch((await m.run('git -C ../moved log --oneline')).out, /two/); await m.run('rm -rf .git'); assert.equal((await m.run('git status')).code, 128);
});
test('a saved world keeps everything', async () => {
  const m = machine(); await m.all(['mkdir r', 'cd r', 'git init', 'echo 1 > a', 'git add .', 'git commit -m one', 'npm init -y', 'npm i dayjs']);
  const again = machine({ world: new World(JSON.parse(JSON.stringify(m.w.snapshot()))) }); await again.run('cd r');
  assert.match((await again.run('git log --oneline')).out, /one/); assert.match((await again.run('npm list')).out, /dayjs@/);
});
test('safety checks can stop a destructive command', async () => {
  const m = machine({ safety: true, answers: ['n', 'n', 'n', 'n'] }); await m.run('echo keep > f.txt');
  await m.run('rm f.txt'); await m.run('echo gone > f.txt'); assert.equal(m.w.fs.read('/home/learner/f.txt'), 'keep\n');
  await m.all(['git init', 'git add f.txt', 'git commit -m one']); await m.run('echo more >> f.txt'); await m.run('git reset --hard'); await m.run('git restore f.txt'); assert.match(m.w.fs.read('/home/learner/f.txt'), /more/);
});
test('permissions', async () => {
  const m = machine(); assert.match((await m.run('cat /etc/shadow')).err, /Permission denied/); assert.equal((await m.run('sudo cat /etc/shadow')).code, 0); assert.match((await m.run('touch /etc/x')).err, /Permission denied/);
  await m.run("printf '#!/bin/bash\\necho hi $1\\n' > s.sh"); assert.equal((await m.run('./s.sh')).code, 126); await m.run('chmod +x s.sh'); assert.equal((await m.run('./s.sh Ana')).out, 'hi Ana\n'); assert.equal((await m.run('bash s.sh Ben')).out, 'hi Ben\n');
});
test('open quotes wait for more input', async () => { const m = machine(); assert.ok((await m.run('echo "hi')).incomplete); assert.ok((await m.run('ls |')).incomplete); assert.ok((await m.run('true &&')).incomplete); });
