// "What could I do now?" Looks at the current folder and repository and offers sensible next commands.
import { Repo } from '../git/repo.js';
import { installed, findRoot } from '../npm/npm.js';
import { join } from '../filesystem/paths.js';

export function suggest(sh) {
  const { world, cwd } = sh, fs = world.fs, out = [], add = (cmd, why) => { if (out.length < 5 && !out.some((o) => o.cmd === cmd)) out.push({ cmd, why }); }, last = world.log.at(-1);
  const repo = Repo.find(world, cwd), ls = sh.profile.id === 'cmd' ? 'dir' : 'ls', cat = sh.profile.id === 'cmd' ? 'type' : 'cat';
  let kids = []; try { kids = fs.list(cwd); } catch { /* folder vanished */ }
  const fromGit = () => {
    if (repo) {
      const s = repo.status();
      if (s.conflicts.length) { add(`${cat} ${s.conflicts[0].p}`, 'Look at the conflict'); add('git status', 'See what is unresolved'); add('git merge --abort', 'Give up the merge'); } else {
        if (s.untracked.length || s.unstaged.length) { add('git status', 'See what changed'); if (s.unstaged.length) add('git diff', 'Read the changes'); if (s.untracked.includes('node_modules/')) add('echo node_modules >> .gitignore', 'Keep packages out of Git'); else add('git add .', 'Stage the changes'); }
        if (s.staged.length) add('git commit -m "Describe the change"', 'Record what is staged');
        const u = repo.upstream(), tip = u && repo.s.refs[u.ref];
        if (repo.head && tip) { const d = repo.aheadBehind(repo.head, tip); if (d.behind) add('git pull', 'Bring in new commits'); else if (d.ahead) add('git push', 'Share your commits'); } else if (repo.head && repo.s.config['remote.origin.url']) add(`git push -u origin ${repo.branch}`, 'First push of this branch');
        if (repo.head && !s.staged.length && !s.unstaged.length) { add('git log --oneline', 'Read the history'); if (repo.branch === 'main') add('git switch -c new-idea', 'Start a branch'); else add('git switch main', 'Back to main'); }
      }
    }
  };
  const fromNpm = () => {
    const root = findRoot(fs, cwd);
    if (fs.isFile(join(root, 'package.json'))) {
      let p = {}; try { p = JSON.parse(fs.read(join(root, 'package.json'))); } catch { add(`${cat} package.json`, 'It has a syntax error'); }
      const deps = Object.keys({ ...p.dependencies, ...p.devDependencies }), have = installed(fs, root), miss = deps.filter((d) => !have['node_modules/' + d]);
      if (miss.length) add('npm install', 'Packages are missing'); else if (p.scripts?.dev && !world.local.procs.some((x) => x.cwd === root)) add('npm run dev', 'Start the development server');
      if (!repo) add('git init', 'Start recording history');
    }
  };
  // whatever the learner is busy with comes first
  if (/^(npm|npx|node|cd|git clone)/.test(last?.line ?? '')) { fromNpm(); fromGit(); } else { fromGit(); fromNpm(); }
  const server = world.local.procs.find((p) => p.port && p.user !== 'root'); if (server) add(`curl http://localhost:${server.port}`, 'Ask the running server');
  if (/^(cd|mkdir|git clone)/.test(last?.line ?? '') || !out.length) add(ls, 'Look around');
  if (cwd === sh.machine.home && fs.isDir(cwd + '/projects')) add('cd projects', 'Go to your projects');
  if (/\/projects$/.test(cwd)) { const p = kids.find((k) => fs.isDir(join(cwd, k))); if (p) add(`cd ${/\s/.test(p) ? `"${p}"` : p}`, 'Open the project'); else { add('mkdir my-project', 'Start something new'); const free = Object.keys(world.hub.repos)[0]; if (free) add(`git clone https://github.com/${free}.git`, 'Get an existing project'); } }
  if (kids.includes('README.md') && !world.log.some((l) => /README/.test(l.line))) add(`${cat} README.md`, 'Read what this is');
  return out.slice(0, 4);
}
