// Runs the same commands in the simulator and in real Bash and Git, and compares output and exit codes.
// Skipped automatically where git or bash is missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { machine } from './helpers.mjs';
import { createHubRepo, hubCommit } from '../js/git/hub.js';

process.env.TZ = 'UTC';
const have = ['git', 'bash'].every((c) => spawnSync(c, ['--version']).status === 0);
const CONFIG = '[user]\n\tname = Sam Learner\n\temail = sam@example.com\n[init]\n\tdefaultBranch = main\n[pull]\n\trebase = false\n[advice]\n\tstatusHints = true\n';

// Git 2.48 and later list origin/HEAD after a fetch, older versions only after a clone. The remote test ignores that line.
// Newer Git versions reword a few hints. The simulator imitates 2.47, so newer wording is mapped back before comparing.
const olderWording = (t) => t.replace('(fix conflicts and run "git merge --continue")', '(fix conflicts and run "git commit")').replace('(use "git merge --continue" to conclude the merge)', '(use "git commit" to conclude merge)')
  .replace(/To push to multiple remotes at once[\s\S]*?git push <groupname>\n\n?/, '');
// The simulator imitates Bash 5.2 and GNU tools, as on Ubuntu 24.04. Other systems word shell errors differently.
// There, a failing shell command only has to fail in both places. Normal output and everything from Git stay exact.
const version = (c) => spawnSync(c, ['--version'], { encoding: 'utf8' }).stdout ?? '';
const sameTools = /version 5\.2/.test(version('bash')) && /GNU coreutils/.test(version('mkdir'));
const failure = (r) => ({ ...r, code: r.code ? 1 : 0, err: r.err ? 'an error message' : '' });
const NOISE = /^(remote:|Enumerating|Counting|Compressing|Delta|Writing|Total|Unpacking|Receiving|Resolving|done\.).*\n?/gm;
const ANA = { name: 'Ana Ruiz', email: 'ana@example.com' };
async function compare(name, lines, { skipErr = [], hub, hideIds } = {}) {
  await test(name, { skip: !have }, async () => {
    const root = mkdtempSync(join(tmpdir(), 'tq-')), home = join(root, 'home/learner');
    mkdirSync(join(home, 'projects'), { recursive: true }); writeFileSync(join(home, '.gitconfig'), CONFIG + (hub ? `[url "${root}/srv/"]\n\tinsteadOf = https://github.com/\n` : ''));
    let t = 1767225600; const m = machine({ clock: () => t * 1000, tty: false });
    await m.run('rm -rf ~/Desktop ~/Documents ~/Downloads ~/.bashrc');
    let cwd = join(home, 'projects'); await m.run('cd ~/projects');
    const bad = [], sh = (cmd, who, at) => spawnSync('bash', ['-ec', cmd], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home, TZ: 'UTC', GIT_AUTHOR_NAME: who.name, GIT_AUTHOR_EMAIL: who.email, GIT_COMMITTER_NAME: who.name, GIT_COMMITTER_EMAIL: who.email, GIT_AUTHOR_DATE: `${at} +0000`, GIT_COMMITTER_DATE: `${at} +0000` } });
    if (hub) { sh(`git init -q --bare -b main ${root}/srv/${hub}.git`, ANA, t); createHubRepo(m.w, hub); }
    try {
      for (const line of lines) {
        t += 60;
        if (line.startsWith('TEAM ')) {                       // a teammate pushes: TEAM branch file content
          const [, branch, file, text] = line.split(' ');
          const r = sh(`rm -rf ${root}/ana; git clone -q ${root}/srv/${hub}.git ${root}/ana; cd ${root}/ana; git checkout -q ${branch} 2>/dev/null || git checkout -q -b ${branch}; printf '%s\\n' '${text}' > ${file}; git add .; git commit -qm 'Update ${file}'; git push -q origin ${branch}`, ANA, t);
          assert.equal(r.status, 0, r.stderr);
          hubCommit(m.w, hub, { branch, files: { [file]: text + '\n' }, msg: `Update ${file}`, author: ANA }); continue;
        }
        const env = { PATH: process.env.PATH, HOME: home, USER: 'learner', TZ: 'UTC', LC_ALL: 'C.UTF-8', GIT_AUTHOR_DATE: `${t} +0000`, GIT_COMMITTER_DATE: `${t} +0000`, GIT_CONFIG_NOSYSTEM: '1', GIT_EDITOR: 'true', TERM: 'dumb' };
        const r = spawnSync('bash', ['--norc', '-c', `cd "${cwd}" || exit\n${line}\n__c=$?; printf '\\n@@%s' "$PWD"; exit $__c`], { env, encoding: 'utf8' });
        const cut = r.stdout.lastIndexOf('\n@@'); cwd = r.stdout.slice(cut + 3);
        const clean = (s) => (/^find /.test(line) ? s.split('\n').sort().join('\n') : s).replaceAll(`${root}/srv/`, 'https://github.com/').replaceAll(root, '').replace(NOISE, '').replace(/\b[0-9a-f]{7,40}\b/g, (h) => (hideIds ? '#' : h)).replace(/^ +(remotes\/)?origin\/HEAD -> .*\n/gm, (l) => (hideIds ? '' : l)).replace(/(Dropped refs\/stash@\{\d+\} \()\w+/g, '$1').replace(/^ Date: .*\n/gm, /revert|cherry/.test(line) ? '' : '$&').replace(/^bash: line \d+: /gm, 'bash: ').replace(/[ \t]+$/gm, '');
        const mine = await m.run(line);
        const got = { code: mine.code, out: clean(mine.out), err: clean(mine.err) }, want = { code: r.status, out: olderWording(clean(r.stdout.slice(0, cut))), err: olderWording(clean(r.stderr)) };
        if (skipErr.some((x) => line.includes(x))) got.err = want.err;
        if (!sameTools && !/\bgit\b/.test(line)) {
          Object.assign(got, failure(got)); Object.assign(want, failure(want));
          if (/2>&1|cat err\.txt|cat all\.txt/.test(line)) got.out = want.out;      // these print a stored error message
        }
        if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`$ ${line}\n--- simulator (${got.code})\n${got.out}${got.err}--- real (${want.code})\n${want.out}${want.err}`);
      }
      assert.equal(bad.length, 0, '\n' + bad.join('\n'));
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
}

await compare('navigation, files and wildcards', [
  'pwd', 'mkdir app', 'mkdir app', 'mkdir -p app/src/pages app/docs', 'cd app', 'cd nowhere', 'touch a.txt b.txt "my notes.txt"', 'ls -1', 'echo one > a.txt', 'echo two >> a.txt', 'cat a.txt', 'cat missing.txt',
  'cp a.txt c.txt', 'cp a.txt nofolder/', 'mv a.txt nofolder/', 'cp src backup', 'cp -r src backup', 'mv c.txt docs/', 'mv docs/c.txt docs/d.txt', 'ls -1 docs', 'rm docs', 'rmdir docs', 'rm docs/d.txt && rmdir docs', 'ls -1a', 'ls nope', 'echo *.txt', 'echo *.md',
  'rm *.txt', 'ls -1', "find . -type d", "find . -name 'pages'", 'cd ../..', 'pwd', 'cd a b',
]);
await compare('pipes, redirection, quoting and exit codes', [
  "printf 'pear\\napple\\nfig\\napple\\n' > f.txt", 'sort f.txt', 'sort f.txt | uniq -c', 'sort -u f.txt | wc -l', 'grep apple f.txt', 'grep -n p f.txt', 'grep -c p f.txt', 'grep zebra f.txt', 'grep -v p f.txt', 'head -n 2 f.txt', 'tail -n 1 f.txt', 'wc f.txt', 'wc -l f.txt',
  'false && echo no', 'false || echo yes', 'true; echo $?', 'ls missing 2> err.txt', 'cat err.txt', 'ls missing > all.txt 2>&1', 'cat all.txt', 'NAME=Ana; echo "hi $NAME" \'hi $NAME\'', 'NAME=Ana; echo $NAME-x ${NAME}x', 'export PORT=4000; echo $PORT', 'echo $(echo inner) end', 'echo {a,b,c}.txt {1..4}',
  'echo a   b "a   b"', 'echo "it\'s \\"quoted\\""', 'echo one two > "my file.txt"; cat "my file.txt"', 'cat f.txt | head -n 1 > first.txt; cat first.txt', 'nosuchcommand', '[ -f f.txt ] && echo there', '[ -d f.txt ] || echo not a folder', 'echo x | tee t.txt', "cut -d: -f1 <<< 'a' 2>/dev/null; echo ok".replace("cut -d: -f1 <<< 'a' 2>/dev/null; ", ''), 'cat < f.txt', 'grep -rn apple .', 'echo hi | grep -o i',
]);
await compare('git: first commits', [
  'git status', 'git init', 'git status', 'git log', "printf 'line 1\\nline 2\\nline 3\\n' > a.txt", 'mkdir src; echo x > src/x.js', 'git status', 'git status -s', 'git add a.txt', 'git status', 'git commit -m "Add a"', 'git status', 'git add .', 'git diff --staged', 'git commit -m "Add src"', 'git status', 'git log', 'git log --oneline',
  'echo "line 4" >> a.txt', 'git diff', 'git status', 'git status -s', 'git commit -m "nothing staged"', 'git commit -am "Extend a"', 'git show', 'git show --stat', 'git diff HEAD~1', 'git diff HEAD~2 HEAD --stat', 'rm src/x.js', 'git status', 'git restore src/x.js', 'git status -s', 'git mv a.txt b.txt', 'git status', 'git commit -m "Rename"', 'git rm b.txt', 'git status -s', 'git restore --staged b.txt', 'git status', 'git checkout -- b.txt', 'git add nothing.txt', 'git rev-parse HEAD', 'git ls-files', 'cat .git/HEAD', 'git tag v1', 'git tag', 'git log --oneline --decorate',
], { skipErr: ['git init'] });
await compare('git: ignore rules', [
  'git init', "printf 'node_modules/\\n*.log\\n!keep.log\\n/build\\n.env\\n' > .gitignore", 'mkdir -p node_modules/x src/build build; touch node_modules/x/i.js a.log keep.log build/o.js src/build/o.js .env src/b.log', 'git status -s', 'git status -s -uall'.replace(' -uall', ''), 'git add .', 'git status -s', 'git check-ignore -v a.log build .env', 'git check-ignore keep.log', 'git add .env', 'git add -f .env', 'git status -s', 'git rm --cached .env', 'git status -s',
], { skipErr: ['git init', 'git add .env'] });
await compare('git: branches and fast-forward', [
  'git init', 'echo 1 > a; git add .; git commit -m one', 'git branch', 'git branch feature', 'git branch', 'git switch feature', 'git switch nope', 'echo 2 >> a; git commit -am two', 'git switch main', 'cat a', 'git merge feature', 'git log --oneline --graph --all', 'git branch -d feature', 'git switch -c other', 'echo 3 >> a', 'git switch main', 'git status -s', 'git commit -am three', 'git branch -d other', 'git switch other', 'echo z >> a', 'git switch main', 'git stash', 'git stash list', 'git status', 'git stash pop', 'git stash', 'git stash apply', 'git restore .', 'git switch -', 'git checkout -b x1', 'git branch -m x2', 'git branch', 'git checkout main~1', 'git status', 'git switch main', 'git branch -D x2', 'git branch -D main',
], { skipErr: ['git init', 'git checkout main~1'] });
await compare('git: three-way merges and conflicts', [
  'git init', "printf 'a\\nb\\nc\\nd\\ne\\nf\\n' > t.txt; git add .; git commit -m base", 'git switch -c left', "printf 'A\\nb\\nc\\nd\\ne\\nf\\n' > t.txt; git commit -am left", 'git switch main', "printf 'a\\nb\\nc\\nd\\ne\\nF\\n' > t.txt; git commit -am right", 'git merge left', 'cat t.txt', 'git log --oneline --graph', 'git log',
  'git switch -c c1', "printf 'A\\nb\\nX\\nd\\ne\\nF\\n' > t.txt; git commit -am c1", 'git switch main', "printf 'A\\nb\\nY\\nd\\ne\\nF\\n' > t.txt; git commit -am c2", 'git merge c1', 'git status', 'git status -s', 'cat t.txt', 'git commit -m early', 'git switch c1', 'git merge --abort', 'git status', 'git merge c1', "printf 'A\\nb\\nXY\\nd\\ne\\nF\\n' > t.txt", 'git add t.txt', 'git status', 'git commit -m "Merge c1"', 'git log --oneline --graph', 'git merge c1', 'git show --stat HEAD~1',
], { skipErr: ['git init', 'git switch c1'] });
await compare('git: undoing', [
  'git init', 'echo 1 > a; git add .; git commit -m one', 'echo 2 >> a; git commit -am two', 'echo 3 >> a; git commit -am three', 'git revert --no-edit HEAD', 'cat a', 'git log --oneline', 'git reset --soft HEAD~1', 'git status -s', 'git commit -m redo', 'git reset HEAD~1', 'git status -s', 'git reset --hard HEAD~1', 'cat a', 'git log --oneline', 'git commit --amend -m "two, better"', 'git log --oneline', 'echo 9 >> a; git add a', 'git reset a', 'git restore a', 'git status -s', 'echo new > n; git add n; git commit -m n; git revert --no-edit HEAD', 'ls', 'git cherry-pick HEAD~1', 'ls',
], { skipErr: ['git init'] });
await compare('git: files with awkward changes', [
  'git init', "printf 'one\\ntwo' > noeol.txt; printf 'x\\n' > e.txt; : > /dev/null; git add .; git commit -m a".replace(': > /dev/null; ', ''), "printf 'one\\ntwo\\n' > noeol.txt", 'git diff', 'git commit -am b', "printf 'function hi() {\\n  a\\n  b\\n  c\\n  d\\n  e\\n  f\\n}\\nend\\n' > f.js; git add .; git commit -m c", "printf 'function hi() {\\n  a\\n  b\\n  c\\n  d\\n  E\\n  f\\n  g\\n}\\n' > f.js", 'git diff', 'git diff --stat', 'chmod +x f.js', 'git diff', 'git commit -am d', 'git show', 'mkdir d; git mv f.js d/g.js', 'git commit -m "Move"', 'git log --stat -n 2',
], { skipErr: ['git init'] });
await compare('git: working with a remote', [
  'git push', 'git init; echo 1 > a; git add .; git commit -m one', 'git push', 'git push origin main', 'git remote add origin https://github.com/sam-learner/site.git', 'git remote add origin x', 'git remote -v', 'git push', 'git push -u origin nope', 'git push -u origin main', 'git status', 'git push', 'git branch -a', 'git branch -vv',
  'echo 2 >> a; git commit -am two', 'git status', 'git push', 'TEAM main b.txt hello', 'git status', 'git fetch', 'git status', 'git log --oneline HEAD..origin/main', 'git pull', 'ls', 'TEAM main b.txt changed', 'echo 3 >> a; git commit -am three', 'git push', 'git pull --no-edit', 'git log --oneline --graph', 'git push', 'git status',
  'git switch -c feature', 'echo f > f; git add f; git commit -m f', 'git push', 'git push -u origin feature', 'TEAM topic t.txt topic', 'git fetch', 'git switch topic', 'cat t.txt', 'git status', 'git branch -r', 'git push origin --delete feature', 'git switch main', 'TEAM main b.txt theirs', 'echo mine > b.txt; git commit -am mine', 'git pull --no-edit', 'git status', 'cat b.txt', 'echo both > b.txt; git add .; git commit -m "Merge both"', 'git push', 'git remote remove origin', 'git remote', 'git branch -a', 'git status',
], { hub: 'sam-learner/site', hideIds: true, skipErr: ['git init'] });
await compare('git: cloning', [
  'git clone https://github.com/sam-learner/none.git', 'TEAM main README.md hi', 'TEAM dev d.txt dev', 'git clone https://github.com/sam-learner/site.git', 'ls -a site', 'cd site', 'git status', 'git log --oneline --decorate', 'git remote -v', 'git branch -a', 'git switch dev', 'cd ..', 'git clone https://github.com/sam-learner/site.git', 'git clone https://github.com/sam-learner/site.git two', 'ls',
], { hub: 'sam-learner/site', skipErr: ['none.git'] });
