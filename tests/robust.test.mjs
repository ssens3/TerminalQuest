// Throws thousands of random, often nonsensical command lines at the simulator. None may crash it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoWorld } from '../js/missions/builder.js';
import { names } from '../js/terminal/registry.js';
import { gitCommands } from '../js/git/commands.js';
import { npmCommands } from '../js/npm/npm.js';
import { complete } from '../js/terminal/completion.js';
import { suggest } from '../js/terminal/suggest.js';
import { World } from '../js/core/world.js';
import { machine } from './helpers.mjs';

const ARGS = ['.', '..', '/', '~', 'src', 'src/main.js', 'README.md', 'nope', '-r', '-f', '-a', '-l', '-n', '3', '-m', 'msg', '--all', '--staged', '--hard', '--cached', 'HEAD', 'HEAD~1', 'HEAD~9', 'main', 'origin', 'origin/main', '-c', '-b', '-d', '-D', 'feat', '--abort', '--continue', 'https://github.com/sam-learner/recipe-box.git', 'dayjs', 'express@4', '-D', 'vite', 'dev', 'build', '--', '*.js', '*', '"a b"', "'q'", '$HOME', '$(pwd)', '5173', '%1', '+x', '600', '-name', '-type', 'f', '/s', '/b', 'localhost:5173', '-i', '', 'a=b', '.git', 'package.json', '-u', '--oneline', '--graph', '1', '-p', 'stash@{0}', 'x.zip', '-9'];
const JOIN = [' | ', ' && ', ' || ', '; ', ' > out.txt ', ' >> out.txt ', ' 2> err.txt ', ' & '];
test('random input never crashes', { timeout: 120000 }, async () => {
  const start = await demoWorld(), data = start.world.snapshot(); let seed = 20270101; const r = (n) => { seed = (seed * 1103515245 + 12345) >>> 0; return Math.floor((seed / 4294967296) * n); }, pick = (l) => l[r(l.length)];
  for (let round = 0; round < 120; round++) {
    const profile = pick(['bash', 'bash', 'ps', 'cmd']), m = machine({ world: new World(structuredClone(data)), profile, answers: ['y', 'n', 'y'], edits: ['text\n', null] }); m.sh.cwd = start.cwd; const done = [];
    for (let i = 0; i < 35; i++) {
      const one = () => { const c = pick(['g', 'g', 'g', 'n', 'x', 'x']), head = c === 'g' ? 'git ' + pick(gitCommands) : c === 'n' ? 'npm ' + pick(npmCommands) : pick(names(profile)); return [head, ...Array.from({ length: r(4) }, () => pick(ARGS))].join(' '); };
      const line = one() + (r(4) === 0 ? pick(JOIN) + one() : ''); done.push(line); if (/^exit|sleep/.test(line)) continue;
      try { await m.run(line); complete(m.sh, line.slice(0, r(line.length))); suggest(m.sh); m.sh.promptParts; JSON.stringify(m.w.snapshot()); m.sh.exited = false; } catch (e) { assert.fail(`${profile}: ${e.stack.split('\n').slice(0, 4).join('\n')}\nafter:\n${done.slice(-6).join('\n')}`); }
    }
  }
});
test('awkward situations', async () => {
  const m = machine({ answers: ['', '', '', '', '', '', '', 'yes'], edits: ['Title from the editor\n\n# comment\n'] });
  await m.all(['mkdir -p a/b', 'cd a/b']); m.w.fs.remove('/home/learner/a', { recursive: true }); for (const l of ['ls', 'pwd', 'git status', 'touch x', 'npm run dev', 'cd ..', 'cd']) await m.run(l); assert.equal(m.sh.cwd, '/home/learner');
  await m.all(['mkdir p', 'cd p', 'npm init']); assert.equal(JSON.parse(m.w.fs.read('/home/learner/p/package.json')).name, 'p');
  await m.all(['git init', 'git add .', 'git commit']); assert.match((await m.run('git log')).out, /Title from the editor/); assert.doesNotMatch((await m.run('git log')).out, /comment/);
  await m.run('echo "{ broken" > package.json'); assert.match((await m.run('npm install')).err, /EJSONPARSE/); await m.run('rm -rf .git'); assert.equal((await m.run('git log')).code, 128);
  assert.equal((await m.run('__proto__')).code, 127); await m.run('touch __proto__'); assert.equal((await m.run('constructor')).code, 127); assert.equal((await m.run('npm install constructor')).code, 1); assert.equal((await m.run('echo $constructor')).out, '\n');
});
