// The git command line. Each subcommand reads and changes the Repo; wording follows real Git.
import { define } from '../terminal/registry.js';
import { parseArgs, closest, clone, plural } from '../core/util.js';
import { join, relative, basename, resolve, dirname, isInside } from '../filesystem/paths.js';
import { globToRegex, hasGlob } from '../filesystem/glob.js';
import { Repo, parseIni, toIni } from './repo.js';
import { hubRepo, keyFromUrl, isSsh, copyObjects, HOST } from './hub.js';
import { patch, stat, changesOf, logEntry, graph, decorate, ago, gitDate } from './print.js';

class GitError extends Error { constructor(msg, code = 128) { super(msg); this.code = code; } }
const die = (msg, code) => { throw new GitError(msg, code); };
const cmds = {};
const NOT_SIMULATED = ['rebase', 'bisect', 'submodule', 'worktree', 'subtree', 'filter-branch', 'am', 'apply', 'format-patch', 'notes', 'gc', 'fsck', 'sparse-checkout', 'maintenance', 'lfs'];

define(['bash', 'ps', 'cmd'], 'git', async (ctx) => {
  let argv = [...ctx.args], cwd = ctx.shell.cwd;
  while (argv[0] === '-C') { cwd = resolve(cwd, argv[1]); argv = argv.slice(2); }
  const [name, ...args] = argv;
  if (name === '--version' || name === '-v' || name === 'version') { ctx.out('git version 2.47.1\n'); return 0; }
  if (!name || name === '--help' || name === 'help') { ctx.out(USAGE); return name ? 0 : 1; }
  let repo = Repo.find(ctx.world, cwd);
  const cfg = repo?.config('alias.' + name) ?? gitconfig(ctx)['alias.' + name];
  const run = cmds[name] ? [name, args] : cfg ? [cfg.split(' ')[0], [...cfg.split(' ').slice(1), ...args]] : null;
  if (!run || !cmds[run[0]]) {
    if (NOT_SIMULATED.includes(name)) { ctx.err(`git ${name} is a real command, but TerminalQuest does not simulate it.\n`); return 1; }
    const near = closest(name, Object.keys(cmds));
    ctx.err(`git: '${name}' is not a git command. See 'git --help'.\n${near ? `\nThe most similar command is\n\t${near}\n` : ''}`); return 1;
  }
  const fn = cmds[run[0]];
  try {
    if (!repo && !fn.anywhere) die('fatal: not a git repository (or any of the parent directories): .git');
    return (await fn({ ...ctx, name: run[0], args: run[1], cwd, repo, rel: (p) => (repo ? repo.rel(resolve(cwd, ctx.win ? p.replace(/\\/g, '/') : p)) : p) })) ?? 0;
  } catch (e) {
    if (!(e instanceof GitError)) throw e;
    ctx.err(e.message + '\n'); return e.code;
  }
});
const USAGE = `usage: git [-v | --version] [-h | --help] [-C <path>] <command> [<args>]

These are common Git commands used in various situations:

start a working area
   clone     Clone a repository into a new directory
   init      Create an empty Git repository

work on the current change
   add       Add file contents to the index
   mv        Move or rename a file
   restore   Restore working tree files
   rm        Remove files from the working tree and from the index

examine the history and state
   diff      Show changes between commits, commit and working tree, etc
   log       Show commit logs
   show      Show various types of objects
   status    Show the working tree status

grow, mark and tweak your common history
   branch    List, create, or delete branches
   commit    Record changes to the repository
   merge     Join two or more development histories together
   reset     Reset current HEAD to the specified state
   revert    Undo a commit by adding a new one
   stash     Set changes aside for later
   switch    Switch branches
   tag       Create, list or delete tags

collaborate
   fetch     Download objects and refs from another repository
   pull      Fetch from and integrate with another repository
   push      Update remote refs along with associated objects
   remote    Manage the set of repositories you track
`;
const gitconfig = (ctx) => { const n = ctx.world.fs.node(join(ctx.machine.home, '.gitconfig')); return n?.t === 'f' ? parseIni(n.data) : {}; };
const shown = (ctx, p) => { const r = relative(ctx.cwd, join(ctx.repo.root, p)); return p.endsWith('/') ? r + '/' : r; };
const reader = (repo, files) => (f) => (f.h in repo.s.objects ? repo.blob(f.h) : files?.[f.h] ?? '');
/** Makes working-folder text available to diff without storing it as an object. */
const workText = (repo) => { const map = {}; const s = repo.scan(); for (const [p, f] of Object.entries(s.files)) if (!(f.h in repo.s.objects)) map[f.h] = repo.world.fs.node(join(repo.root, p)).data; return { files: s.files, map }; };
const identity = (ctx) => {
  const name = ctx.repo.config('user.name'), email = ctx.repo.config('user.email');
  if (!name || !email) die(`Author identity unknown

*** Please tell me who you are.

Run

  git config --global user.email "you@example.com"
  git config --global user.name "Your Name"

to set your account's default identity.
Omit --global to set the identity only in this repository.

fatal: unable to auto-detect email address (got '${ctx.user}@questbox.(none)')`);
  return { name, email };
};
/** Turns path arguments into a test. '.' means this folder; wildcards work. */
function pathspec(ctx, specs) {
  const tests = specs.map((raw) => {
    const s = raw === ':/' ? '' : ctx.rel(raw.replace(/\/$/, '') || '/');
    if (raw !== ':/' && s === '' && resolve(ctx.cwd, raw) !== ctx.repo.root) die(`fatal: ${raw}: '${raw}' is outside repository at '${ctx.repo.root}'`);
    const re = hasGlob(s) ? globToRegex(s, { slash: true }) : null, ci = ctx.win;
    return { raw, hit: (p) => s === '' || (ci ? p.toLowerCase() === s.toLowerCase() || p.toLowerCase().startsWith(s.toLowerCase() + '/') : p === s || p.startsWith(s + '/')) || !!re?.test(p), s };
  });
  return { tests, any: (p) => tests.some((t) => t.hit(p.replace(/\/$/, ''))) };
}

cmds.init = (ctx) => {
  const { flags, rest } = parseArgs(ctx.args, { takes: ['b', 'initial-branch'] });
  const root = rest[0] ? resolve(ctx.cwd, rest[0]) : ctx.cwd;
  const had = !!ctx.world.fs.node(join(root, '.git'))?.repo;
  const own = ctx.world.fs.node(root); if (own && !ctx.fs.can(own, 'w')) die(`${root}/.git: Permission denied`);
  const def = gitconfig(ctx)['init.defaultbranch'], b = flags.b ?? flags['initial-branch'] ?? def ?? 'master';
  if (!had && !def && !flags.b && !flags['initial-branch']) ctx.err("hint: Using 'master' as the name for the initial branch. This default branch name\nhint: is subject to change. To configure the initial branch name to use in all\nhint: of your new repositories, which will suppress this warning, call:\nhint:\nhint: \tgit config --global init.defaultBranch <name>\n");
  Repo.init(ctx.world, root, b);
  if (!flags.q) ctx.out(`${had ? 'Reinitialized existing' : 'Initialized empty'} Git repository in ${ctx.win ? ctx.show(root).replace(/\\/g, '/') : root}/.git/\n`);
};
cmds.init.anywhere = true;

const trackLine = (repo) => {
  const u = repo.upstream(), tip = u && repo.s.refs[u.ref];
  if (!u || !repo.head) return '';
  if (!tip) return `Your branch is based on '${u.shown}', but the upstream is gone.\n  (use "git branch --unset-upstream" to fixup)\n\n`;
  const { ahead, behind } = repo.aheadBehind(repo.head, tip);
  if (!ahead && !behind) return `Your branch is up to date with '${u.shown}'.\n\n`;
  if (!behind) return `Your branch is ahead of '${u.shown}' by ${plural(ahead, 'commit')}.\n  (use "git push" to publish your local commits)\n\n`;
  if (!ahead) return `Your branch is behind '${u.shown}' by ${plural(behind, 'commit')}, and can be fast-forwarded.\n  (use "git pull" to update your local branch)\n\n`;
  return `Your branch and '${u.shown}' have diverged,\nand have ${ahead} and ${behind} different commits each, respectively.\n  (use "git pull" if you want to integrate the remote branch with yours)\n\n`;
};
const LABEL = { A: 'new file:   ', M: 'modified:   ', D: 'deleted:    ', R: 'renamed:    ' };
const where = (repo) => (repo.s.head.ref ? `On branch ${repo.branch}` : `HEAD detached at ${repo.short(repo.head)}`);
cmds.status = (ctx) => {
  const { repo, c } = ctx, { flags } = parseArgs(ctx.args), st = repo.status(), { s: state } = repo;
  const name = (f) => (f.old ? `${shown(ctx, f.old)} -> ${shown(ctx, f.p)}` : shown(ctx, f.p));
  ctx.world.emit('inspect', { what: 'git status' });
  if (flags.s || flags.short || flags.porcelain) {
    const rows = new Map(), put = (p, i, k) => { const r = rows.get(p) ?? [' ', ' ']; r[i] = k; rows.set(p, r); };
    if (flags.b || flags.branch) { const u = repo.upstream(); ctx.out(`## ${repo.branch}${u ? '...' + u.shown : ''}\n`); }
    st.staged.forEach((f) => put(name(f), 0, f.k)); st.unstaged.forEach((f) => put(name(f), 1, f.k));
    st.conflicts.forEach((f) => rows.set(shown(ctx, f.p), { 'both modified': ['U', 'U'], 'both added': ['A', 'A'], 'deleted by them': ['U', 'D'], 'deleted by us': ['D', 'U'] }[f.kind]));
    ctx.out([...rows].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([p, [x, y]]) => `${x === 'U' ? c.red(x) : c.green(x)}${c.red(y)} ${p}\n`).join('') + st.untracked.map((p) => `${c.red('??')} ${shown(ctx, p)}\n`).join(''));
    return;
  }
  let o = where(repo) + '\n' + (repo.s.head.ref ? trackLine(repo) : '');
  if (!repo.head) o += '\nNo commits yet\n\n';
  if (state.merge) o += st.conflicts.length ? 'You have unmerged paths.\n  (fix conflicts and run "git commit")\n  (use "git merge --abort" to abort the merge)\n\n' : 'All conflicts fixed but you are still merging.\n  (use "git commit" to conclude merge)\n\n';
  if (state.revert) o += `You are currently ${state.revert.pick ? 'cherry-picking' : 'reverting'} commit ${repo.short(state.revert.h)}.\n  (${st.conflicts.length ? `fix conflicts and run "git ${state.revert.pick ? 'cherry-pick' : 'revert'} --continue"` : `all conflicts fixed: run "git ${state.revert.pick ? 'cherry-pick' : 'revert'} --continue"`})\n  (use "git ${state.revert.pick ? 'cherry-pick' : 'revert'} --abort" to cancel the ${state.revert.pick ? 'cherry-pick' : 'revert'} operation)\n\n`;
  if (st.staged.length) o += `Changes to be committed:\n${state.merge ? '' : `  (use "git ${repo.head ? 'restore --staged' : 'rm --cached'} <file>..." to unstage)\n`}` + st.staged.map((f) => c.green(`\t${LABEL[f.k]}${name(f)}`) + '\n').join('') + '\n';
  if (st.conflicts.length) o += `Unmerged paths:\n${st.conflicts.some((f) => /deleted/.test(f.kind)) ? '  (use "git add/rm <file>..." as appropriate to mark resolution)' : '  (use "git add <file>..." to mark resolution)'}\n` + st.conflicts.map((f) => c.red(`\t${(f.kind + ':').padEnd(/deleted/.test(f.kind) ? 17 : 17)}${shown(ctx, f.p)}`) + '\n').join('') + '\n';
  if (st.unstaged.length) o += `Changes not staged for commit:\n  (use "git add${st.unstaged.some((f) => f.k === 'D') ? '/rm' : ''} <file>..." to update what will be committed)\n  (use "git restore <file>..." to discard changes in working directory)\n` + st.unstaged.map((f) => c.red(`\t${LABEL[f.k]}${name(f)}`) + '\n').join('') + '\n';
  if (st.untracked.length) o += 'Untracked files:\n  (use "git add <file>..." to include in what will be committed)\n' + st.untracked.map((p) => c.red(`\t${shown(ctx, p)}`) + '\n').join('') + '\n';
  if (flags.ignored && st.ignored.length) o += 'Ignored files:\n  (use "git add -f <file>..." to include in what will be committed)\n' + st.ignored.map((p) => c.red(`\t${shown(ctx, p)}`) + '\n').join('') + '\n';
  if (!st.staged.length) {
    if (st.unstaged.length || st.conflicts.length) o += 'no changes added to commit (use "git add" and/or "git commit -a")\n';
    else if (st.untracked.length) o += 'nothing added to commit but untracked files present (use "git add" to track)\n';
    else if (!state.merge) o += repo.head ? 'nothing to commit, working tree clean\n' : 'nothing to commit (create/copy files and use "git add" to track)\n';
  }
  ctx.out(o);
};

cmds.add = (ctx) => {
  const { repo } = ctx, { flags, rest } = parseArgs(ctx.args), all = flags.A || flags.all, upd = flags.u || flags.update;
  if (flags.p || flags.patch || flags.i) die('TerminalQuest does not simulate interactive adding (git add -p).', 1);
  if (!rest.length && !all && !upd) { ctx.err("Nothing specified, nothing added.\nhint: Maybe you wanted to say 'git add .'?\nhint: Disable this message with \"git config advice.addEmptyPathspec false\"\n"); return 0; }
  const spec = pathspec(ctx, rest.length ? rest : [':/']), st = repo.status();
  const known = new Set([...Object.keys(repo.s.index), ...Object.keys(repo.s.conflicts)]);
  const every = [...new Set([...known, ...st.untrackedFiles])];
  const refused = [];
  for (const t of spec.tests) {
    if (every.some((p) => t.hit(p.replace(/\/$/, ''))) || t.s === '') continue;
    const full = resolve(ctx.cwd, t.raw.replace(/\\/g, '/')), node = ctx.world.fs.node(full);
    if (node && repo.ignoreRule(t.s, node.t === 'd')) { if (flags.f || flags.force) ctx.world.fs.walk(full, (p, n) => { if (n.t === 'f') every.push(repo.rel(p)); }); else refused.push(t.s); continue; }
    if (node?.t === 'd') continue;
    die(`fatal: pathspec '${t.raw}' did not match any files`);
  }
  if (refused.length) { ctx.err(`The following paths are ignored by one of your .gitignore files:\n${refused.join('\n')}\nhint: Use -f if you really want to add them.\nhint: Disable this message with "git config advice.addIgnoredFile false"\n`); return 1; }
  for (const p of every) {
    if (!spec.any(p) || (upd && !known.has(p))) continue;
    if (p.endsWith('/')) { ctx.err(`warning: adding embedded git repository: ${p.slice(0, -1)}\nhint: You've added another git repository inside your current repository.\nhint: The simulator skips it.\n`); continue; }
    if (flags.n || flags['dry-run']) { ctx.out(`add '${p}'\n`); continue; }
    repo.stage(p);
    if (flags.v) ctx.out(`add '${p}'\n`);
  }
  repo.save('add');
};

const finishCommit = (ctx, { msg, amend, extraParents = [], why = 'commit', who, at }) => {
  const { repo } = ctx, id = who ?? identity(ctx), old = repo.commit(repo.head), first = !repo.head;
  const parents = amend ? old.parents : [repo.head, ...extraParents].filter(Boolean), base = repo.commit(parents[0])?.tree ?? {};
  const h = repo.putCommit({ tree: repo.s.index, parents, msg, ...id, at: amend ? old.at : at, ct: ctx.world.now() });
  repo.setHead(h, `${why}${amend ? ' (amend)' : first ? ' (initial)' : extraParents.length ? ' (merge)' : ''}: ${msg.split('\n')[0]}`);
  repo.s.merge = null; repo.s.revert = null;
  repo.save('commit');
  const list = extraParents.length ? [] : Repo.renames(Repo.compare(base, repo.s.index));
  ctx.out(`[${repo.branch ?? 'detached HEAD'}${parents.length ? '' : ' (root-commit)'} ${repo.short(h)}] ${msg.split('\n')[0]}\n${repo.commit(h).ct ? ` Date: ${gitDate(repo.commit(h))}\n` : ''}${list.length ? stat(list, reader(repo), ctx.c, { totalsOnly: true, modes: true }) : ''}`);
  return h;
};
cmds.commit = async (ctx) => {
  const { repo } = ctx, { flags, rest } = parseArgs(ctx.args, { takes: ['m', 'message', 'author', 'F'] });
  const msgFlag = [flags.m ?? flags.message ?? []].flat();
  if (Object.keys(repo.s.conflicts).length) { ctx.out(Object.keys(repo.s.conflicts).map((p) => `U\t${p}\n`).join('')); die(`error: Committing is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use 'git add/rm <file>'\nhint: as appropriate to mark resolution and make a commit.\nfatal: Exiting because of an unresolved conflict.`); }
  identity(ctx);
  if (flags.a || flags.all) for (const p of Object.keys(repo.s.index)) repo.stage(p);
  if (rest.length) {
    if (msgFlag.length && !rest.some((r) => ctx.world.fs.exists(resolve(ctx.cwd, r)))) die(rest.map((r) => `error: pathspec '${r}' did not match any file(s) known to git`).join('\n'), 1);
    const spec = pathspec(ctx, rest); for (const p of Object.keys(repo.s.index)) if (spec.any(p)) repo.stage(p);
  }
  const amend = !!flags.amend, st = repo.status(), old = repo.commit(repo.head);
  if (amend && !old) die('fatal: You have nothing to amend.');
  if (!st.staged.length && !amend && !flags['allow-empty'] && !repo.s.merge) { await cmds.status({ ...ctx, args: [] }); return 1; }
  let msg = msgFlag.join('\n\n');
  if (!msg) {
    if (amend && (flags.edit === false || flags['no-edit'])) msg = old.msg;
    else {
      const seed = repo.s.merge?.msg ?? (amend ? old.msg : '');
      const note = `${seed}\n# Please enter the commit message for your changes. Lines starting\n# with '#' will be ignored, and an empty message aborts the commit.\n#\n# On branch ${repo.branch ?? 'HEAD'}\n# Changes to be committed:\n${st.staged.map((f) => `#\t${LABEL[f.k]}${f.p}`).join('\n')}\n`;
      if (flags['no-edit'] !== undefined && seed) msg = seed;
      else {
        const text = await ctx.edit(ctx.show(join(repo.root, '.git/COMMIT_EDITMSG')), note, { title: 'Commit message' });
        msg = (text ?? '').split('\n').filter((l) => !l.startsWith('#')).join('\n').trim();
      }
    }
  }
  if (!msg.trim()) { ctx.err('Aborting commit due to empty commit message.\n'); return 1; }
  finishCommit(ctx, { msg, amend, extraParents: repo.s.merge ? [repo.s.merge.head] : [] });
};

cmds.log = (ctx) => {
  const { repo, c } = ctx, { flags, rest } = parseArgs(ctx.args, { takes: ['n', 'author', 'grep', 'max-count'] });
  if (!repo.head && !flags.all) die(`fatal: your current branch '${repo.branch}' does not have any commits yet`);
  const cut = flags['--'], paths = cut !== undefined ? rest.slice(cut) : rest.filter((r) => !repo.resolve(r) && !r.includes('..') && (ctx.world.fs.exists(resolve(ctx.cwd, r)))), revs = (cut !== undefined ? rest.slice(0, cut) : rest).filter((r) => !paths.includes(r));
  let starts = [], stop = [];
  for (const r of revs) {
    const m = /^(.*?)\.\.(.*)$/.exec(r), get = (x) => repo.resolve(x || 'HEAD') ?? die(`fatal: ambiguous argument '${r}': unknown revision or path not in the working tree.\nUse '--' to separate paths from revisions, like this:\n'git <command> [<revision>...] -- [<file>...]'`);
    if (m) { stop.push(get(m[1])); starts.push(get(m[2])); } else starts.push(get(r));
  }
  if (flags.all) starts = [...new Set([repo.head, ...Object.values(repo.s.refs)].filter(Boolean))];
  if (!starts.length) starts = [repo.head];
  let list = repo.history(starts, stop, !!flags.graph);
  if (flags.author) list = list.filter((h) => new RegExp(flags.author, 'i').test(`${repo.commit(h).name} <${repo.commit(h).email}>`));
  if (flags.grep) list = list.filter((h) => new RegExp(flags.grep, 'i').test(repo.commit(h).msg));
  if (paths.length) { const spec = pathspec(ctx, paths); list = list.filter((h) => changesOf(repo, h).some((f) => spec.any(f.p) || (f.old && spec.any(f.old)))); }
  const short = Object.keys(flags).find((k) => /^\d+$/.test(k)), n = +(flags.n ?? flags['max-count'] ?? short ?? 0);
  if (n) list = list.slice(0, n);
  ctx.world.emit('inspect', { what: 'git log' });
  const opt = { oneline: flags.oneline, showRefs: ctx.tty || flags.decorate }, fmt = flags.pretty ?? flags.format;
  const body = (h) => {
    if (typeof fmt === 'string' && fmt !== 'oneline') { const k = repo.commit(h); return fmt.replace(/^format:/, '').replace(/%(h|H|s|an|ae|ar|ad|d)/g, (_, x) => ({ h: repo.short(h), H: h, s: k.msg.split('\n')[0], an: k.name, ae: k.email, ar: ago(ctx.world.now() - k.at), ad: new Date(k.at).toString(), d: decorate(repo, h, c) }[x])).split('\n'); }
    const l = logEntry(repo, h, c, opt);
    if ((flags.stat || flags.p || flags.patch) && repo.commit(h).parents.length < 2) { const ch = changesOf(repo, h); l.push(...((flags.oneline ? '' : '\n') + (flags.stat ? stat(ch, reader(repo), c) : patch(ch, reader(repo), c))).replace(/\n$/, '').split('\n')); }
    return l;
  };
  if (flags.graph) ctx.out(graph(repo, list, body, c));
  else ctx.out(list.map((h) => body(h).join('\n') + '\n').join(flags.oneline || fmt ? '' : '\n'));
};
cmds.show = (ctx) => {
  const { repo, c } = ctx, { flags, rest } = parseArgs(ctx.args), target = rest[0] ?? 'HEAD', m = /^(.*?):(.+)$/.exec(target);
  if (m) { const f = repo.commit(repo.resolve(m[1] || 'HEAD'))?.tree[m[2]]; if (!f) die(`fatal: path '${m[2]}' does not exist in '${m[1]}'`); ctx.out(repo.blob(f.h)); return; }
  const h = repo.resolve(target) ?? die(`fatal: ambiguous argument '${target}': unknown revision or path not in the working tree.`);
  const ch = changesOf(repo, h);
  ctx.out(logEntry(repo, h, c, { showRefs: ctx.tty, oneline: flags.oneline }).join('\n') + '\n' + (repo.commit(h).parents.length > 1 ? '' : (flags.oneline ? '' : '\n') + (flags.stat ? stat(ch, reader(repo), c) : flags['name-only'] ? ch.map((f) => f.p + '\n').join('') : patch(ch, reader(repo), c))));
  ctx.world.emit('inspect', { what: 'git show' });
};
cmds.diff = (ctx) => {
  const { repo, c } = ctx, { flags, rest } = parseArgs(ctx.args), cut = flags['--'];
  let revs = [], paths = [];
  rest.forEach((r, i) => { if (cut !== undefined ? i < cut : r.includes('..') || (repo.resolve(r) && !ctx.world.fs.exists(resolve(ctx.cwd, r)))) revs.push(r); else { if (cut === undefined && !ctx.world.fs.exists(resolve(ctx.cwd, r)) && !repo.s.index[ctx.rel(r)]) die(`fatal: ambiguous argument '${r}': unknown revision or path not in the working tree.\nUse '--' to separate paths from revisions, like this:\n'git <command> [<revision>...] -- [<file>...]'`); paths.push(r); } });
  revs = revs.flatMap((r) => { const m = /^(.*?)(\.{2,3})(.*)$/.exec(r); if (!m) return [r]; const a = m[1] || 'HEAD', b = m[3] || 'HEAD'; return m[2] === '...' ? [repo.mergeBase(repo.resolve(a), repo.resolve(b)), b] : [a, b]; });
  const tree = (r) => repo.commit(repo.resolve(r) ?? die(`fatal: ambiguous argument '${r}': unknown revision or path not in the working tree.`)).tree;
  const work = workText(repo), tracked = Object.fromEntries(Object.entries(work.files).filter(([p]) => repo.s.index[p]));
  const [a, b] = revs.length > 1 ? [tree(revs[0]), tree(revs[1])] : flags.staged || flags.cached ? [revs[0] ? tree(revs[0]) : repo.headTree, repo.s.index] : revs.length ? [tree(revs[0]), tracked] : [repo.s.index, tracked];
  let list = Repo.compare(a, b);
  if (revs.length || flags.staged || flags.cached) list = Repo.renames(list);
  if (!revs.length && !flags.staged && !flags.cached) for (const [p, k] of Object.entries(repo.s.conflicts)) { const n = work.files[p]; if (n && k.o) list.push({ p, k: 'M', from: k.o, to: n }); }
  if (paths.length) { const s = pathspec(ctx, paths); list = list.filter((f) => s.any(f.p)); }
  const read = reader(repo, work.map);
  ctx.world.emit('inspect', { what: 'git diff' });
  ctx.out(flags.stat ? stat(list, read, c) : flags['name-only'] ? list.map((f) => f.p + '\n').join('') : flags['name-status'] ? list.map((f) => `${f.k}\t${f.p}\n`).join('') : patch(list, read, c));
};

// --- branches ---
const validName = (n) => /^(?![-/.])[^\s~^:?*[\\]+(?<![/.])$/.test(n) && !n.includes('..');
const createBranch = (repo, name, at) => {
  if (!validName(name)) die(`fatal: '${name}' is not a valid branch name`);
  if (repo.s.refs['refs/heads/' + name]) die(`fatal: a branch named '${name}' already exists`);
  repo.s.refs['refs/heads/' + name] = at;
};
const track = (repo, b, remote, name = b) => { repo.s.config[`branch.${b}.remote`] = remote; repo.s.config[`branch.${b}.merge`] = 'refs/heads/' + name; };
cmds.branch = (ctx) => {
  const { repo, c } = ctx, { flags, rest } = parseArgs(ctx.args, { takes: ['set-upstream-to', 'u'] });
  if (flags['show-current']) { if (repo.branch) ctx.out(repo.branch + '\n'); return; }
  const up = flags['set-upstream-to'] ?? flags.u;
  if (up) { const [remote, ...n] = up.split('/'), b = rest[0] ?? repo.branch; if (!repo.s.refs['refs/remotes/' + up]) die(`fatal: the requested upstream branch '${up}' does not exist`); track(repo, b, remote, n.join('/')); repo.save('branch'); ctx.out(`branch '${b}' set up to track '${up}'.\n`); return; }
  if (flags['unset-upstream']) { delete repo.s.config[`branch.${repo.branch}.remote`]; delete repo.s.config[`branch.${repo.branch}.merge`]; repo.save('branch'); return; }
  if (flags.d || flags.D || flags.delete) {
    let code = 0;
    if (!rest.length) die('fatal: branch name required');
    for (const b of rest) {
      const ref = flags.r ? 'refs/remotes/' + b : 'refs/heads/' + b, h = repo.s.refs[ref];
      if (!h) { ctx.err(`error: branch '${b}' not found\n`); code = 1; continue; }
      if (b === repo.branch) { ctx.err(`error: cannot delete branch '${b}' used by worktree at '${repo.root}'\n`); code = 1; continue; }
      const u = repo.upstream(b), against = (u && repo.s.refs[u.ref]) || repo.head;
      if (!flags.D && !flags.r && !repo.isAncestor(h, against)) { ctx.err(`error: the branch '${b}' is not fully merged\nhint: If you are sure you want to delete it, run 'git branch -D ${b}'\n`); code = 1; continue; }
      delete repo.s.refs[ref]; delete repo.s.config[`branch.${b}.remote`]; delete repo.s.config[`branch.${b}.merge`];
      ctx.out(`Deleted ${flags.r ? 'remote-tracking ' : ''}branch ${b} (was ${repo.short(h)}).\n`);
    }
    repo.save('branch'); return code;
  }
  if (flags.m || flags.M || flags.move) {
    const to = rest.at(-1), from = rest.length > 1 ? rest[0] : repo.branch, f = 'refs/heads/' + from, t = 'refs/heads/' + to;
    if (!to) die('fatal: branch name required');
    if (!validName(to)) die(`fatal: '${to}' is not a valid branch name`);
    if (repo.s.refs[t] && from !== to && !flags.M) die(`fatal: a branch named '${to}' already exists`);
    if (!repo.s.refs[f] && repo.branch !== from) die(`fatal: no branch named '${from}'`);
    if (repo.s.refs[f] && from !== to) { repo.s.refs[t] = repo.s.refs[f]; delete repo.s.refs[f]; }
    if (repo.s.head.ref === f) repo.s.head.ref = t;
    for (const k of ['remote', 'merge']) { const v = repo.s.config[`branch.${from}.${k}`]; if (v && from !== to) { repo.s.config[`branch.${to}.${k}`] = v; delete repo.s.config[`branch.${from}.${k}`]; } }
    repo.save('branch'); return;
  }
  if (rest.length) {
    const at = repo.resolve(rest[1] ?? 'HEAD') ?? die(`fatal: not a valid object name: '${rest[1] ?? repo.branch}'`);
    createBranch(repo, rest[0], at);
    if (rest[1] && repo.s.refs['refs/remotes/' + rest[1]]) { const [r, ...n] = rest[1].split('/'); track(repo, rest[0], r, n.join('/')); ctx.out(`branch '${rest[0]}' set up to track '${rest[1]}'.\n`); }
    repo.save('branch'); return;
  }
  const rows = [], long = flags.v || flags.vv, merged = flags.merged && repo.ancestors(repo.head), unmerged = flags['no-merged'] && repo.ancestors(repo.head);
  if (!flags.r) { if (!repo.branch && repo.head) rows.push(['* ', c.green(`(HEAD detached at ${repo.short(repo.head)})`), repo.head]); for (const b of repo.branches()) rows.push([b === repo.branch ? '* ' : '  ', b === repo.branch ? c.green(b) : b, repo.s.refs['refs/heads/' + b], b]); }
  if ((flags.r || flags.a) && repo.s.originHead) rows.push(['  ', c.red((flags.a ? 'remotes/' : '') + 'origin/HEAD') + ` -> origin/${repo.s.originHead}`, repo.head]);
  if (flags.r || flags.a) for (const b of repo.remoteBranches()) rows.push(['  ', c.red((flags.a ? 'remotes/' : '') + b), repo.s.refs['refs/remotes/' + b]]);
  const list = rows.filter((r) => (!merged || merged.has(r[2])) && (!unmerged || !unmerged.has(r[2])));
  const w = Math.max(0, ...list.map((r) => (r[3] ?? '').length));
  ctx.out(list.map(([mark, n, h, b]) => { const u = b && repo.upstream(b), tip = u && repo.s.refs[u.ref], ab = tip && repo.aheadBehind(h, tip), extra = ab && [ab.ahead && `ahead ${ab.ahead}`, ab.behind && `behind ${ab.behind}`].filter(Boolean).join(', '); return mark + (long ? n + ' '.repeat(Math.max(0, w - (b ?? '').length)) + ` ${repo.short(h)} ${u && (flags.vv || String(ctx.args).includes('vv')) ? `[${c.blue(u.shown)}${extra ? ': ' + extra : ''}] ` : extra ? `[${extra}] ` : ''}${repo.commit(h).msg.split('\n')[0]}` : n) + '\n'; }).join(''));
};
const blocked = (repo, target, verb, what) => {
  const { dirty, loose } = repo.blockers(target);
  let m = '';
  if (dirty.length) m += `error: Your local changes to the following files would be overwritten by ${verb}:\n${dirty.map((p) => '\t' + p + '\n').join('')}Please commit your changes or stash them before you ${what}.\n`;
  if (loose.length) m += `error: The following untracked working tree files would be overwritten by ${verb}:\n${loose.map((p) => '\t' + p + '\n').join('')}Please move or remove them before you ${what}.\n`;
  if (m) die(m + 'Aborting', 1);
};
function switchTo(ctx, name, { create, detach, at, force }) {
  const { repo } = ctx;
  if (repo.s.merge) die('fatal: cannot switch branch while merging\nConsider "git merge --quit" or "git worktree add".');
  if (Object.keys(repo.s.conflicts).length) die(`${Object.keys(repo.s.conflicts).map((p) => p + ': needs merge\n').join('')}error: you need to resolve your current index first`, 1);
  if (create) {
    const h = at ? repo.resolve(at) ?? die(`fatal: invalid reference: ${at}`) : repo.head;
    if (h && h !== repo.head) { blocked(repo, repo.commit(h).tree, 'checkout', 'switch branches'); }
    if (h) createBranch(repo, name, h); else if (!validName(name)) die(`fatal: '${name}' is not a valid branch name`);
    if (h) repo.moveTo(repo.commit(h).tree);
    const old = repo.branch ?? repo.short(repo.head);
    repo.s.head = { ref: 'refs/heads/' + name }; repo.log(repo.head, h, `checkout: moving from ${old} to ${name}`); repo.previous = old;
    if (at && repo.s.refs['refs/remotes/' + at]) { const [r, ...n] = at.split('/'); track(repo, name, r, n.join('/')); ctx.out(`branch '${name}' set up to track '${at}'.\n`); }
    repo.s.prev = old; repo.save('switch'); ctx.err(`Switched to a new branch '${name}'\n`); return 0;
  }
  if (name === '-') name = repo.s.prev ?? die("error: pathspec '-' did not match any file(s) known to git", 1);
  const ref = 'refs/heads/' + name;
  if (!detach && !repo.s.refs[ref]) {
    const remote = repo.remoteBranches().filter((b) => b.slice(b.indexOf('/') + 1) === name);
    if (remote.length === 1) return switchTo(ctx, name, { create: true, at: remote[0] });
    return null;
  }
  if (!detach && name === repo.branch) { repo.s.prev = name; for (const f of repo.status().unstaged) ctx.out(`${f.k}\t${f.p}\n`); ctx.err(`Already on '${name}'\n`); ctx.out(trackLine(repo).replace(/\n$/, '')); return 0; }
  const h = repo.resolve(name) ?? die(`fatal: invalid reference: ${name}`), t = repo.commit(h).tree;
  if (force) repo.hardReset(t); else { blocked(repo, t, 'checkout', 'switch branches'); repo.moveTo(t); }
  const old = repo.branch ?? repo.short(repo.head), left = !repo.branch && repo.head;
  repo.s.head = detach ? { hash: h } : { ref }; repo.s.prev = old;
  repo.log(left || null, h, `checkout: moving from ${old} to ${name}`); repo.save('switch');
  for (const f of repo.status().unstaged) ctx.out(`${f.k}\t${f.p}\n`);
  if (left && left !== h) ctx.err(`Previous HEAD position was ${repo.short(left)} ${repo.commit(left).msg.split('\n')[0]}\n`);
  if (detach) ctx.err(`${ctx.name === 'checkout' ? `Note: switching to '${name}'.\n\nYou are in 'detached HEAD' state. You can look around, make experimental\nchanges and commit them, and you can discard any commits you make in this\nstate without impacting any branches by switching back to a branch.\n\n` : ''}HEAD is now at ${repo.short(h)} ${repo.commit(h).msg.split('\n')[0]}\n`);
  else { ctx.err(`Switched to branch '${name}'\n`); ctx.out(trackLine(repo).replace(/\n$/, '')); }
  return 0;
}
cmds.switch = (ctx) => {
  const { flags, rest } = parseArgs(ctx.args, { takes: ['c', 'create', 'C'] }), make = flags.c ?? flags.create ?? flags.C;
  if (make) return switchTo(ctx, make, { create: true, at: rest[0] });
  if (!rest[0]) die('fatal: missing branch or commit argument');
  if (flags.d || flags.detach) return switchTo(ctx, rest[0], { detach: true });
  const r = switchTo(ctx, rest[0], { force: flags.f || flags['discard-changes'] });
  if (r === null) die(ctx.repo.resolve(rest[0]) ? `fatal: a branch is expected, got commit '${rest[0]}'\nhint: If you want to detach HEAD at the commit, try again with the --detach option.` : `fatal: invalid reference: ${rest[0]}`);
  return r;
};
cmds.checkout = async (ctx) => {
  const { repo } = ctx, { flags, rest } = parseArgs(ctx.args, { takes: ['b', 'B'] }), cut = flags['--'];
  if (flags.b) return switchTo(ctx, flags.b, { create: true, at: rest[0] });
  if (!rest.length) { for (const f of repo.status().unstaged) ctx.out(`${f.k}\t${f.p}\n`); return; }
  if (cut === undefined && rest.length === 1) {
    const r = switchTo(ctx, rest[0], {}); if (r !== null) return r;
    if (repo.resolve(rest[0])) return switchTo(ctx, rest[0], { detach: true });
  }
  const src = cut === 0 ? null : rest.length > 1 && repo.resolve(rest[0]) ? rest[0] : null, paths = src ? rest.slice(1) : rest;
  return restorePaths(ctx, paths, { source: src, work: true, index: !!src, quiet: cut !== undefined });
};
async function restorePaths(ctx, paths, { source, work, index, quiet = true }) {
  const { repo } = ctx, spec = pathspec(ctx, paths), from = source ? repo.commit(repo.resolve(source) ?? die(`fatal: could not resolve ${source}`)).tree : index ? repo.headTree : repo.s.index;
  for (const t of spec.tests) if (![...Object.keys(from), ...Object.keys(repo.s.index)].some(t.hit)) die(`error: pathspec '${t.raw}' did not match any file(s) known to git`, 1);
  const list = [...new Set([...Object.keys(from), ...Object.keys(repo.s.index)])].filter(spec.any);
  if (work) { const cur = repo.scan().files, lost = list.filter((p) => cur[p] && cur[p].h !== from[p]?.h); if (lost.length && !(await ctx.danger(`unsaved edits in ${lost.join(', ')} will be discarded. Git keeps no copy of them.`))) return 1; }
  for (const p of list) {
    if (index) { if (from[p]) repo.s.index[p] = { ...from[p] }; else delete repo.s.index[p]; delete repo.s.conflicts[p]; }
    if (work) { if (from[p]) repo.writeFile(p, from[p]); else if (source) repo.deleteFile(p); }
  }
  repo.save('restore');
  if (!quiet) ctx.err(`Updated ${plural(list.length, 'path')} from ${source ? repo.short(repo.resolve(source)) : 'the index'}\n`);
  return 0;
}
cmds.restore = (ctx) => {
  const { flags, rest } = parseArgs(ctx.args, { takes: ['source', 's'] }), staged = flags.staged || flags.S;
  if (!rest.length) die('fatal: you must specify path(s) to restore');
  return restorePaths(ctx, rest, { source: flags.source ?? flags.s, index: !!staged, work: !staged || !!(flags.worktree || flags.W) });
};
cmds.reset = async (ctx) => {
  const { repo } = ctx, { flags, rest } = parseArgs(ctx.args), cut = flags['--'];
  const rev = rest[0] && cut !== 0 && repo.resolve(rest[0]) && !ctx.world.fs.exists(resolve(ctx.cwd, rest[0])) ? rest[0] : null, paths = rev ? rest.slice(1) : rest;
  if (paths.length) {
    const spec = pathspec(ctx, paths), from = rev ? repo.commit(repo.resolve(rev)).tree : repo.headTree;
    const list = [...new Set([...Object.keys(from), ...Object.keys(repo.s.index)])].filter(spec.any);
    if (!list.length) die(`fatal: ambiguous argument '${paths[0]}': unknown revision or path not in the working tree.\nUse '--' to separate paths from revisions, like this:\n'git <command> [<revision>...] -- [<file>...]'`);
    for (const p of list) { if (from[p]) repo.s.index[p] = { ...from[p] }; else delete repo.s.index[p]; delete repo.s.conflicts[p]; }
  } else {
    const h = repo.resolve(rev ?? 'HEAD');
    if (!h && rev) die(`fatal: ambiguous argument '${rev}': unknown revision or path not in the working tree.`);
    const tree = repo.commit(h)?.tree ?? {};
    if (flags.hard) {
      const st = repo.status(), gone = h && repo.head ? repo.history([repo.head], [h]).length : 0;
      if ((st.staged.length || st.unstaged.length || gone) && !(await ctx.danger(`--hard throws away ${[st.staged.length + st.unstaged.length && 'uncommitted edits to tracked files', gone && plural(gone, 'commit') + ' from this branch'].filter(Boolean).join(' and ')}.`))) return 1;
    }
    repo.s.orig = repo.head;
    if (flags.hard) repo.hardReset(tree); else if (!flags.soft) { repo.s.index = clone(tree); repo.s.conflicts = {}; repo.s.merge = null; repo.s.revert = null; }
    if (h && h !== repo.head) repo.setHead(h, `reset: moving to ${rev}`);
    if (flags.hard) { repo.save('reset'); ctx.out(`HEAD is now at ${repo.short(h)} ${repo.commit(h).msg.split('\n')[0]}\n`); return; }
  }
  repo.save('reset');
  if (!flags.soft) { const u = repo.status().unstaged; if (u.length) ctx.out('Unstaged changes after reset:\n' + u.map((f) => `${f.k}\t${f.p}\n`).join('')); }
};

// --- joining histories ---
async function mergeInto(ctx, h, label, { ff = true, ffOnly, msg, edit }) {
  const { repo } = ctx, c = repo.commit(h);
  if (repo.s.merge) die('fatal: You have not concluded your merge (MERGE_HEAD exists).\nPlease, commit your changes before you merge.');
  if (!repo.head) { repo.hardReset(c.tree); repo.setHead(h, `merge ${label}: Fast-forward`); repo.save('merge'); return 0; }
  if (repo.isAncestor(h, repo.head)) { ctx.out('Already up to date.\n'); return 0; }
  const old = repo.head, oldTree = repo.headTree;
  if (repo.isAncestor(repo.head, h) && ff) {
    blocked(repo, c.tree, 'merge', 'merge');
    repo.moveTo(c.tree); repo.setHead(h, `merge ${label}: Fast-forward`); repo.s.orig = old; repo.save('merge');
    ctx.out(`Updating ${repo.short(old)}..${repo.short(h)}\nFast-forward\n` + stat(Repo.renames(Repo.compare(oldTree, c.tree)), reader(repo), ctx.c, { modes: true }));
    return 0;
  }
  if (ffOnly) die('fatal: Not possible to fast-forward, aborting.');
  const base = repo.mergeBase(repo.head, h);
  if (!base) die('fatal: refusing to merge unrelated histories');
  const res = repo.merge3(repo.commit(base).tree, oldTree, c.tree, { ours: 'HEAD', theirs: label });
  const st = repo.status(); if (st.staged.length) die(`error: Your local changes to the following files would be overwritten by merge:\n  ${st.staged.map((f) => f.p).join(' ')}`, 2);
  const touched = { ...oldTree, ...res.files }; for (const p of Object.keys(oldTree)) if (!res.files[p] && !res.conflicts[p]) delete touched[p]; for (const p of Object.keys(res.conflicts)) touched[p] = { h: 'conflict', m: '100644' };
  blocked(repo, touched, 'merge', 'merge');
  repo.applyMerge(res); repo.s.orig = old;
  ctx.out(res.notes.map((n) => n + '\n').join(''));
  const text = msg ?? `Merge ${label.includes('/') && repo.s.refs['refs/remotes/' + label] ? 'remote-tracking branch' : 'branch'} '${label}'${['main', 'master'].includes(repo.branch) ? '' : ` into ${repo.branch}`}`;
  if (Object.keys(res.conflicts).length) { repo.s.merge = { head: h, label, msg: text }; repo.save('merge'); ctx.out('Automatic merge failed; fix conflicts and then commit the result.\n'); return 1; }
  repo.s.merge = { head: h, label, msg: text };
  const id = identity(ctx), m = repo.putCommit({ tree: repo.s.index, parents: [old, h], msg: text, ...id });
  repo.s.merge = null; repo.setHead(m, `merge ${label}: Merge made by the 'ort' strategy.`); repo.save('merge');
  ctx.out("Merge made by the 'ort' strategy.\n" + stat(Repo.renames(Repo.compare(oldTree, repo.s.index)), reader(repo), ctx.c, { modes: true }));
  return 0;
}
cmds.merge = async (ctx) => {
  const { repo } = ctx, { flags, rest } = parseArgs(ctx.args, { takes: ['m'] });
  if (flags.abort) {
    if (!repo.s.merge) die('fatal: There is no merge to abort (MERGE_HEAD missing).');
    repo.hardReset(repo.headTree); repo.save('merge'); return;
  }
  if (flags.continue) { if (!repo.s.merge) die('fatal: There is no merge in progress (MERGE_HEAD missing).'); return cmds.commit({ ...ctx, name: 'commit', args: [] }); }
  if (!rest[0]) die('fatal: No remote for the current branch.');
  const h = repo.resolve(rest[0]) ?? die(`merge: ${rest[0]} - not something we can merge${repo.remoteBranches().includes('origin/' + rest[0]) ? `\n\nDid you mean this?\n\torigin/${rest[0]}` : ''}`, 1);
  return mergeInto(ctx, h, rest[0], { ff: !flags['no-ff'], ffOnly: flags['ff-only'], msg: flags.m });
};
const replay = (pick) => async (ctx) => {
  const { repo } = ctx, word = pick ? 'cherry-pick' : 'revert', { flags, rest } = parseArgs(ctx.args, { takes: ['m'] });
  if (flags.abort) { if (!repo.s.revert) die(`error: no cherry-pick or revert in progress\nfatal: ${word} failed`); repo.hardReset(repo.headTree); repo.save(word); return; }
  if (flags.continue) { const r = repo.s.revert ?? die(`error: no cherry-pick or revert in progress\nfatal: ${word} failed`); if (Object.keys(repo.s.conflicts).length) return cmds.commit(ctx); finishCommit(ctx, { msg: r.msg, why: word }); return; }
  if (!rest[0]) die(`usage: git ${word} <commit>`, 129);
  for (const r of rest) {
    const h = repo.resolve(r) ?? die(`fatal: bad revision '${r}'`), c = repo.commit(h);
    if (c.parents.length > 1 && !flags.m) die(`error: commit ${h} is a merge but no -m option was given.\nfatal: ${word} failed`);
    const st = repo.status(); if (st.staged.length || st.unstaged.length) die(`error: your local changes would be overwritten by ${word}.\nhint: commit your changes or stash them to proceed.\nfatal: ${word} failed`);
    const parent = repo.commit(c.parents[(flags.m ?? 1) - 1])?.tree ?? {}, title = c.msg.split('\n')[0];
    const msg = pick ? c.msg : `Revert "${title}"\n\nThis reverts commit ${h}${c.parents.length > 1 ? `, reversing\nchanges made to ${c.parents[flags.m - 1]}` : ''}.`;
    const res = repo.merge3(pick ? parent : c.tree, repo.headTree, pick ? c.tree : parent, { ours: 'HEAD', theirs: pick ? `${repo.short(h)} (${title})` : `parent of ${repo.short(h)} (${title})` });
    repo.applyMerge(res); ctx.out(res.notes.map((n) => n + '\n').join(''));
    if (Object.keys(res.conflicts).length) { repo.s.revert = { h, msg, pick }; repo.save(word); ctx.err(`error: could not ${pick ? 'apply' : 'revert'} ${repo.short(h)}... ${title}\nhint: After resolving the conflicts, mark them with\nhint: "git add/rm <pathspec>", then run\nhint: "git ${word} --continue".\nhint: To abort and get back to the state before "git ${word}",\nhint: run "git ${word} --abort".\n`); return 1; }
    if (flags['no-commit'] || flags.n) { repo.save(word); continue; }
    finishCommit(ctx, { msg, why: word, ...(pick ? { who: { name: c.name, email: c.email }, at: c.at } : {}) });
  }
};
cmds.revert = replay(false);
cmds['cherry-pick'] = replay(true);

cmds.stash = async (ctx) => {
  const { repo } = ctx, [sub = 'push', ...more] = ctx.args[0]?.startsWith('-') ? ['push', ...ctx.args] : ctx.args, { flags, rest } = parseArgs(more, { takes: ['m', 'message'] });
  const n = +(/^(?:stash@\{)?(\d+)\}?$/.exec(rest[0] ?? '0')?.[1] ?? 0), entry = () => repo.s.stash[n] ?? die(repo.s.stash.length ? `error: stash@{${n}} is not a valid reference` : 'No stash entries found.', 1);
  if (sub === 'list') { ctx.out(repo.s.stash.map((s, i) => `stash@{${i}}: ${s.msg}\n`).join('')); return; }
  if (sub === 'clear') { if (repo.s.stash.length && !(await ctx.danger(`this deletes ${plural(repo.s.stash.length, 'stash', 'stashes')}.`))) return 1; repo.s.stash = []; repo.save('stash'); return; }
  if (sub === 'drop') { const s = entry(); if (!(await ctx.danger('this deletes the stashed changes.'))) return 1; repo.s.stash.splice(n, 1); repo.save('stash'); ctx.out(`Dropped refs/stash@{${n}} (${s.h})\n`); return; }
  if (sub === 'show') { const s = entry(), list = Repo.compare(repo.commit(s.base).tree, s.tree); ctx.out(flags.p ? patch(list, reader(repo), ctx.c) : stat(list, reader(repo), ctx.c)); return; }
  if (sub === 'pop' || sub === 'apply') {
    const s = entry(), st = repo.status(); if (st.conflicts.length) die('error: you have unmerged paths; resolve them first', 1);
    const changed = Repo.compare(repo.commit(s.base).tree, s.tree).map((f) => f.p), dirty = [...st.unstaged, ...st.staged].map((f) => f.p).filter((p) => changed.includes(p));
    if (dirty.length) die(`error: Your local changes to the following files would be overwritten by merge:\n${dirty.map((p) => '\t' + p).join('\n')}\nPlease commit your changes or stash them before you merge.\nAborting`, 1);
    const idx = clone(repo.s.index), res = repo.merge3(repo.commit(s.base).tree, idx, s.tree, { ours: 'Updated upstream', theirs: 'Stashed changes' });
    repo.applyMerge(res);
    if (Object.keys(res.conflicts).length) { repo.save('stash'); ctx.out(res.notes.map((x) => x + '\n').join('')); ctx.err('The stash entry is kept in case you need it again.\n'); return 1; }
    repo.s.index = Object.fromEntries(Object.entries(res.files).filter(([p]) => idx[p] || !repo.commit(s.base).tree[p]).map(([p, f]) => [p, idx[p] ?? f]));   // edits come back unstaged
    for (const [p, text] of Object.entries(s.untracked)) { ctx.world.fs.mkdir(dirname(join(repo.root, p)), { parents: true }); ctx.world.fs.write(join(repo.root, p), text); }
    if (sub === 'pop') repo.s.stash.splice(n, 1);
    repo.save('stash'); await cmds.status({ ...ctx, args: [] });
    if (sub === 'pop') ctx.out(`Dropped refs/stash@{${n}} (${s.h})\n`);
    return;
  }
  if (sub !== 'push' && sub !== 'save') die(`fatal: subcommand wasn't specified; 'push' can't be assumed due to unexpected token '${sub}'`);
  if (!repo.head) die('You do not have the initial commit yet', 1);
  const st = repo.status(), withNew = flags.u || flags['include-untracked'];
  if (!st.staged.length && !st.unstaged.length && !(withNew && st.untracked.length)) { ctx.out('No local changes to save\n'); return; }
  const tree = {}; for (const p of Object.keys(repo.s.index)) { const f = ctx.world.fs.node(join(repo.root, p)); if (f?.t === 'f') tree[p] = { h: repo.putBlob(f.data), m: repo.s.index[p].m }; }
  const title = repo.commit(repo.head).msg.split('\n')[0], m = flags.m ?? flags.message ?? (sub === 'save' ? rest.join(' ') : ''), msg = m ? `On ${repo.branch ?? '(no branch)'}: ${m}` : `WIP on ${repo.branch ?? '(no branch)'}: ${repo.short(repo.head)} ${title}`;
  const untracked = withNew ? Object.fromEntries(st.untrackedFiles.filter((p) => !p.endsWith('/')).map((p) => [p, ctx.world.fs.node(join(repo.root, p)).data])) : {};
  repo.s.stash.unshift({ msg, tree, base: repo.head, untracked, h: repo.putCommit({ tree, parents: [repo.head], msg, ...identity(ctx) }) });
  repo.hardReset(repo.headTree); for (const p of Object.keys(untracked)) repo.deleteFile(p);
  repo.save('stash'); ctx.out(`Saved working directory and index state ${msg}\n`);
};

// --- files, tags, settings ---
cmds.rm = async (ctx) => {
  const { repo } = ctx, { flags, rest } = parseArgs(ctx.args); if (!rest.length) die('usage: git rm [--cached] [-r] <file>...', 129);
  const spec = pathspec(ctx, rest), list = Object.keys(repo.s.index).filter(spec.any);
  for (const t of spec.tests) { if (!Object.keys(repo.s.index).some(t.hit)) die(`fatal: pathspec '${t.raw}' did not match any files`); if (!flags.r && Object.keys(repo.s.index).some((p) => t.hit(p) && p !== t.s && !hasGlob(t.s))) die(`fatal: not removing '${t.raw}' recursively without -r`); }
  const cur = repo.scan().files, dirty = list.filter((p) => cur[p] && cur[p].h !== repo.headTree[p]?.h);
  if (dirty.length && !flags.cached && !flags.f) die(`error: the following file has ${repo.s.index[dirty[0]].h === cur[dirty[0]].h ? 'changes staged in the index' : 'local modifications'}:\n    ${dirty.join('\n    ')}\n(use --cached to keep the file, or -f to force removal)`, 1);
  if (!flags.cached && !(await ctx.danger(`this deletes ${list.join(', ')} from the folder and stages the deletion.`))) return 1;
  for (const p of list) { delete repo.s.index[p]; delete repo.s.conflicts[p]; if (!flags.cached) repo.deleteFile(p); ctx.out(`rm '${p}'\n`); }
  repo.save('rm');
};
cmds.mv = (ctx) => {
  const { repo } = ctx, { rest } = parseArgs(ctx.args); if (rest.length < 2) die('usage: git mv <source> <destination>', 129);
  const from = ctx.rel(rest[0]), target = resolve(ctx.cwd, rest[1]), to = ctx.world.fs.isDir(target) ? join(target, basename(from)) : target, hits = Object.keys(repo.s.index).filter((p) => p === from || p.startsWith(from + '/'));
  if (!ctx.world.fs.exists(join(repo.root, from))) die(`fatal: bad source, source=${from}, destination=${repo.rel(to)}`);
  if (!hits.length) die(`fatal: not under version control, source=${from}, destination=${repo.rel(to)}`);
  if (ctx.world.fs.isFile(to)) die(`fatal: destination exists, source=${from}, destination=${repo.rel(to)}`);
  if (!ctx.world.fs.isDir(dirname(to))) die(`fatal: renaming '${from}' failed: No such file or directory`);
  ctx.world.fs.move(join(repo.root, from), to);
  for (const p of hits) { repo.s.index[repo.rel(to) + p.slice(from.length)] = repo.s.index[p]; delete repo.s.index[p]; }
  repo.save('mv');
};
cmds.tag = (ctx) => {
  const { repo } = ctx, { flags, rest } = parseArgs(ctx.args, { takes: ['m', 'message'] });
  if (flags.d || flags.delete) { for (const t of rest) { const h = repo.s.refs['refs/tags/' + t]; if (!h) { ctx.err(`error: tag '${t}' not found.\n`); return 1; } delete repo.s.refs['refs/tags/' + t]; ctx.out(`Deleted tag '${t}' (was ${repo.short(h)})\n`); } repo.save('tag'); return; }
  if (!rest.length || flags.l) { ctx.out(repo.tags().map((t) => t + '\n').join('')); return; }
  if (repo.s.refs['refs/tags/' + rest[0]] && !flags.f) die(`fatal: tag '${rest[0]}' already exists`);
  repo.s.refs['refs/tags/' + rest[0]] = repo.resolve(rest[1] ?? 'HEAD') ?? die(`fatal: Failed to resolve '${rest[1] ?? 'HEAD'}' as a valid ref.`); repo.save('tag');
};
cmds.config = (ctx) => {
  const { flags, rest } = parseArgs(ctx.args, { takes: ['unset'] }), file = join(ctx.machine.home, '.gitconfig');
  if (rest[0] === 'list') { rest.shift(); flags.list = true; } else if (['get', 'set'].includes(rest[0])) rest.shift();
  const glob = gitconfig(ctx), key = (rest[0] ?? '').toLowerCase().replace(/^(\w+)\.(.*)\.(\w+)$/, (_, a, b, k) => `${a}.${rest[0].split('.').slice(1, -1).join('.')}.${k}`), local = ctx.repo && !flags.global;
  const put = (map) => ctx.world.fs.write(file, toIni(map).replace('defaultbranch', 'defaultBranch'));
  if (flags.list || flags.l) { ctx.out(Object.entries({ ...(flags.local ? {} : glob), ...(flags.global ? {} : ctx.repo?.s.config) }).map(([k, v]) => `${k}=${v}\n`).join('')); return; }
  if (flags.unset) { const k = String(flags.unset).toLowerCase(); if (local) { delete ctx.repo.s.config[k]; ctx.repo.save('config'); } else { delete glob[k]; put(glob); } return; }
  if (!key.includes('.')) die(`error: key does not contain a section: ${rest[0] ?? ''}`, 2);
  if (rest[1] === undefined) { const v = local ? ctx.repo.config(key) : glob[key]; if (v === undefined) return 1; ctx.out(v + '\n'); return; }
  if (local) { ctx.repo.s.config[key] = rest[1]; ctx.repo.save('config'); } else if (flags.global) { glob[key] = rest[1]; put(glob); } else die('fatal: not in a git directory');
};
cmds.config.anywhere = true;
cmds.reflog = (ctx) => ctx.out(ctx.repo.s.reflog.map((r, i) => `${ctx.c.yellow(ctx.repo.short(r.to))} HEAD@{${i}}: ${r.why}\n`).join(''));
cmds['rev-parse'] = (ctx) => { const { flags, rest } = parseArgs(ctx.args); if (flags['show-toplevel']) { ctx.out(ctx.repo.root + '\n'); return; } if (flags['is-inside-work-tree']) { ctx.out('true\n'); return; } if (flags['abbrev-ref']) { ctx.out((ctx.repo.branch ?? 'HEAD') + '\n'); return; } const h = ctx.repo.resolve(rest[0] ?? 'HEAD') ?? die(`fatal: ambiguous argument '${rest[0]}': unknown revision or path not in the working tree.`); ctx.out((flags.short ? ctx.repo.short(h) : h) + '\n'); };
cmds['ls-files'] = (ctx) => { const { flags } = parseArgs(ctx.args), st = flags.o || flags.others ? ctx.repo.status() : null; ctx.out((st ? st.untrackedFiles : Object.keys(ctx.repo.s.index).sort()).map((p) => p + '\n').join('')); };
cmds['check-ignore'] = (ctx) => {
  const { flags, rest } = parseArgs(ctx.args); let hit = 1;
  for (const p of rest) { const rel = ctx.rel(p), r = ctx.repo.ignoreRule(rel, ctx.world.fs.isDir(join(ctx.repo.root, rel))); if (r && !r.neg && !ctx.repo.s.index[rel]) { hit = 0; ctx.out(flags.v || flags.verbose ? `${r.base ? r.base + '/' : ''}.gitignore:${r.line}:${r.raw}\t${p}\n` : p + '\n'); } }
  ctx.world.emit('inspect', { what: 'git check-ignore' });
  return hit;
};
cmds.clean = async (ctx) => {
  const { flags } = parseArgs(ctx.args), list = ctx.repo.status().untracked.filter((p) => flags.d || !p.endsWith('/'));
  if (!flags.f && !flags.n) die('fatal: clean.requireForce is true and -f not given: refusing to clean');
  if (!flags.n && list.length && !(await ctx.danger(`this deletes ${plural(list.length, 'untracked item')} for good.`))) return 1;
  for (const p of list) { ctx.out(`${flags.n ? 'Would remove' : 'Removing'} ${p}\n`); if (!flags.n) ctx.world.fs.remove(join(ctx.repo.root, p), { recursive: true }); }
};
cmds.blame = (ctx) => {
  if (!ctx.args.length) die('usage: git blame <file>', 129);
  const p = ctx.rel(ctx.args.at(-1)), { repo } = ctx; if (!repo.headTree[p]) die(`fatal: no such path '${p}' in HEAD`);
  const text = (h) => { const f = repo.commit(h)?.tree[p]; return f ? repo.blob(f.h).replace(/\n$/, '').split('\n') : []; };
  const rows = text(repo.head).map((l) => { let h = repo.head; for (let q = repo.commit(h).parents[0]; q && text(q).includes(l); q = repo.commit(q).parents[0]) h = q; return [h, l]; });
  ctx.out(rows.map(([h, l], i) => `${ctx.c.yellow(repo.short(h))} (${repo.commit(h).name.padEnd(12)} ${new Date(repo.commit(h).at).toISOString().slice(0, 10)} ${String(i + 1).padStart(2)}) ${l}\n`).join(''));
};

// --- remotes ---
const remoteUrl = (repo, name) => repo.s.config[`remote.${name}.url`];
const remotes = (repo) => Object.keys(repo.s.config).filter((k) => /^remote\..+\.url$/.test(k)).map((k) => k.slice(7, -4));
/** Finds the server side of a URL, or explains why it cannot be reached. */
function connect(ctx, url, { write } = {}) {
  const key = keyFromUrl(url), { hub, net } = ctx.world;
  if (!key) die(`fatal: '${url}' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.`);
  if (!net.online) die(`fatal: unable to access '${url}': Could not resolve host: github.com`);
  if (isSsh(url) && !hub.sshKey) die('git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.');
  const h = hub.repos[key];
  if (!h || (h.visibility === 'private' && h.owner !== hub.user && !h.collaborators.includes(hub.user))) die(`remote: Repository not found.\nfatal: repository '${url.replace(/\/?$/, '/')}' not found`);
  if (write && hub.auth !== 'ok') die(hub.auth === 'password' ? `remote: Support for password authentication was removed on August 13, 2021.\nfatal: Authentication failed for '${url}/'` : `remote: Invalid username or token.\nfatal: Authentication failed for '${url}/'`);
  if (write && h.owner !== hub.user && !h.collaborators.includes(hub.user)) die(`remote: Permission to ${key}.git denied to ${hub.user}.\nfatal: unable to access '${url}/': The requested URL returned error: 403`);
  return { key, server: hubRepo(ctx.world, key) };
}
cmds.remote = (ctx) => {
  const { repo } = ctx, { flags, rest } = parseArgs(ctx.args), [sub, name, url] = rest, cfg = repo.s.config;
  const need = () => { if (!remoteUrl(repo, name)) die(`error: No such remote '${name}'`, 2); };
  if (!sub) { ctx.out(remotes(repo).map((r) => (flags.v ? `${r}\t${remoteUrl(repo, r)} (fetch)\n${r}\t${remoteUrl(repo, r)} (push)\n` : r + '\n')).join('')); ctx.world.emit('inspect', { what: 'git remote' }); return; }
  if (sub === 'add') { if (!name || !url) die('usage: git remote add <name> <url>', 129); if (remoteUrl(repo, name)) die(`error: remote ${name} already exists.`, 3); cfg[`remote.${name}.url`] = url; cfg[`remote.${name}.fetch`] = `+refs/heads/*:refs/remotes/${name}/*`; } else if (sub === 'remove' || sub === 'rm') { need(); if (name === 'origin') delete repo.s.originHead; for (const k of Object.keys(cfg)) if (k.startsWith(`remote.${name}.`)) delete cfg[k]; for (const b of repo.branches()) if (cfg[`branch.${b}.remote`] === name) { delete cfg[`branch.${b}.remote`]; delete cfg[`branch.${b}.merge`]; } for (const r of Object.keys(repo.s.refs)) if (r.startsWith(`refs/remotes/${name}/`)) delete repo.s.refs[r]; } else if (sub === 'set-url') { need(); cfg[`remote.${name}.url`] = url; } else if (sub === 'get-url') { need(); ctx.out(remoteUrl(repo, name) + '\n'); return; } else if (sub === 'rename') { need(); for (const k of Object.keys(cfg)) if (k.startsWith(`remote.${name}.`)) { cfg[k.replace(`remote.${name}.`, `remote.${url}.`)] = cfg[k]; delete cfg[k]; } for (const r of Object.keys(repo.s.refs)) if (r.startsWith(`refs/remotes/${name}/`)) { repo.s.refs[r.replace(`refs/remotes/${name}/`, `refs/remotes/${url}/`)] = repo.s.refs[r]; delete repo.s.refs[r]; } for (const b of repo.branches()) if (cfg[`branch.${b}.remote`] === name) cfg[`branch.${b}.remote`] = url; } else if (sub === 'show') { need(); ctx.out(`* remote ${name}\n  Fetch URL: ${remoteUrl(repo, name)}\n  Push  URL: ${remoteUrl(repo, name)}\n  Remote branches:\n${repo.remoteBranches().filter((b) => b.startsWith(name + '/')).map((b) => `    ${b.slice(name.length + 1)} tracked\n`).join('')}`); return; } else die(`error: unknown subcommand: \`${sub}'`, 129);
  repo.save('remote');
};
function fetchFrom(ctx, name, { prune, quiet } = {}) {
  const { repo } = ctx, url = remoteUrl(repo, name) ?? die(`fatal: '${name}' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.`);
  const { server } = connect(ctx, url), rows = [], heads = server.branches();
  const n = copyObjects(server, repo, heads.map((b) => server.s.refs['refs/heads/' + b]));
  for (const b of heads) {
    const ref = `refs/remotes/${name}/${b}`, h = server.s.refs['refs/heads/' + b], old = repo.s.refs[ref];
    if (old === h) continue;
    repo.s.refs[ref] = h;
    rows.push(old ? (repo.isAncestor(old, h) ? ['   ', `${repo.short(old)}..${repo.short(h)}`, b, `${name}/${b}`] : [' + ', `${repo.short(old)}...${repo.short(h)}`, b, `${name}/${b}  (forced update)`]) : [' * ', '[new branch]', b, `${name}/${b}`]);
  }
  for (const t of server.tags()) if (!repo.s.refs['refs/tags/' + t]) { repo.s.refs['refs/tags/' + t] = server.s.refs['refs/tags/' + t]; copyObjects(server, repo, [server.s.refs['refs/tags/' + t]]); rows.push([' * ', '[new tag]', t, t]); }
  if (prune) for (const r of repo.remoteBranches()) if (r.startsWith(name + '/') && !heads.includes(r.slice(name.length + 1))) { delete repo.s.refs['refs/remotes/' + r]; rows.push([' - ', '[deleted]', '(none)', r]); }
  if (rows.length && !quiet) { const w = Math.max(10, ...rows.map((r) => r[2].length)); ctx.err(`${n ? `remote: Enumerating objects: ${n}, done.\nremote: Total ${n} (delta 0), reused 0 (delta 0)\nUnpacking objects: 100% (${n}/${n}), done.\n` : ''}From ${url.replace(/\.git$/, '')}\n` + rows.map(([m, a, b, c]) => `${m}${a.padEnd(17)} ${b.padEnd(w)} -> ${c}\n`).join('')); }
  repo.save('fetch');
  return rows;
}
cmds.fetch = async (ctx) => {
  const { flags, rest } = parseArgs(ctx.args), all = remotes(ctx.repo);
  if (!all.length && !rest[0]) return 0;
  await ctx.wait(500);
  for (const r of flags.all ? all : [rest[0] ?? ctx.repo.upstream()?.remote ?? (all.includes('origin') ? 'origin' : all[0])]) fetchFrom(ctx, r, { prune: flags.p || flags.prune });
};
cmds.pull = async (ctx) => {
  const { repo } = ctx, { flags, rest } = parseArgs(ctx.args), u = repo.upstream(), remote = rest[0] ?? u?.remote ?? 'origin';
  if (flags.rebase || flags.r) die('TerminalQuest does not simulate rebasing. Use git pull to merge instead.', 1);
  if (!rest[0] && !remotes(repo).length) die(`fatal: No remote repository specified.  Please, specify either a URL or a\nremote name from which new revisions should be fetched.`, 1);
  await ctx.wait(500);
  fetchFrom(ctx, remote);
  const b = rest[1] ?? u?.name;
  if (!b) { ctx.err(`There is no tracking information for the current branch.\nPlease specify which branch you want to merge with.\nSee git-pull(1) for details.\n\n    git pull <remote> <branch>\n\nIf you wish to set tracking information for this branch you can do so with:\n\n    git branch --set-upstream-to=${remote}/<branch> ${repo.branch}\n\n`); return 1; }
  const h = repo.s.refs[`refs/remotes/${remote}/${b}`] ?? die(`fatal: couldn't find remote ref ${b}`, 1);
  if (repo.head && !repo.isAncestor(h, repo.head) && !repo.isAncestor(repo.head, h) && !('no-rebase' in flags) && !('ff-only' in flags) && repo.config('pull.rebase') === undefined && repo.config('pull.ff') === undefined) die('hint: You have divergent branches and need to specify how to reconcile them.\nhint: You can do so by running one of the following commands sometime before\nhint: your next pull:\nhint:\nhint:   git config pull.rebase false  # merge\nhint:   git config pull.rebase true   # rebase\nhint:   git config pull.ff only       # fast-forward only\nfatal: Need to specify how to reconcile divergent branches.');
  const url = remoteUrl(repo, remote);
  return mergeInto(ctx, h, h, { ffOnly: flags['ff-only'], msg: `Merge branch '${b}' of ${url.replace(/\.git$/, '')}` });
};
cmds.push = async (ctx) => {
  const { repo } = ctx, { flags, rest } = parseArgs(ctx.args), u = repo.upstream(), remote = rest[0] ?? u?.remote ?? (remotes(repo).includes('origin') ? 'origin' : null), force = flags.f || flags.force || flags['force-with-lease'];
  if (!remote) die('fatal: No configured push destination.\nEither specify the URL from the command-line or configure a remote repository using\n\n    git remote add <name> <url>\n\nand then push using the remote name\n\n    git push <name>\n');
  const url = remoteUrl(repo, remote) ?? (keyFromUrl(remote) ? remote : die(`fatal: '${remote}' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.`));
  const setUp = flags.u || flags['set-upstream'];
  if (rest.length < 2 && !flags.tags && !flags.all) {
    if (!repo.branch) die('fatal: You are not currently on a branch.\nTo push the history leading to the current (detached HEAD)\nstate now, use\n\n    git push origin HEAD:<name-of-remote-branch>\n');
    if (!u && repo.config('push.autosetupremote') !== 'true') die(`fatal: The current branch ${repo.branch} has no upstream branch.\nTo push the current branch and set the remote as upstream, use\n\n    git push --set-upstream ${remote} ${repo.branch}\n\nTo have this happen automatically for branches without a tracking\nupstream, see 'push.autoSetupRemote' in 'git help config'.\n`);
  }
  const specs = flags.all ? repo.branches() : rest.length > 1 ? rest.slice(1) : flags.tags ? [] : [u ? `${repo.branch}:${u.name}` : repo.branch];
  const jobs = specs.map((s) => { let [src, dst] = s.split(':'); if (src === 'HEAD') src = repo.branch; if (flags.d || flags.delete || src === '') return { del: true, dst: dst ?? src }; return { src, dst: dst ?? src, tag: !!repo.s.refs['refs/tags/' + src], h: repo.resolve(src) }; });
  for (const j of jobs) if (!j.del && !j.h) die(`error: src refspec ${j.src} does not match any\nerror: failed to push some refs to '${url}'`, 1);
  if (flags.tags) for (const t of repo.tags()) jobs.push({ src: t, dst: t, tag: true, h: repo.s.refs['refs/tags/' + t] });
  if (force && !(await ctx.danger('a forced push replaces the branch on the server. Commits your teammates pushed can disappear from it.'))) return 1;
  await ctx.wait(700);
  const { key, server } = connect(ctx, url, { write: true }), rows = []; let bad = null, sent = 0;
  for (const j of jobs) {
    const ref = (j.tag ? 'refs/tags/' : 'refs/heads/') + j.dst, old = server.s.refs[ref], tr = `refs/remotes/${remote}/${j.dst}`;
    if (j.del) { if (!old) die(`error: unable to delete '${j.dst}': remote ref does not exist\nerror: failed to push some refs to '${url}'`, 1); delete server.s.refs[ref]; delete repo.s.refs[tr]; rows.push(` - [deleted]         ${j.dst}`); continue; }
    if (old === j.h) { if (setUp && !j.tag) track(repo, j.src, remote, j.dst); repo.s.refs[tr] ??= j.h; continue; }
    if (old && !force && (!repo.commit(old) || !repo.isAncestor(old, j.h))) { bad = repo.commit(old) ? 'non-fast-forward' : 'fetch first'; rows.push(` ! [rejected]        ${j.src} -> ${j.dst} (${bad})`); continue; }
    sent += copyObjects(repo, server, [j.h]);
    server.s.refs[ref] = j.h; if (!j.tag) repo.s.refs[tr] = j.h;
    rows.push(old ? (repo.isAncestor(old, j.h) ? `   ${repo.short(old)}..${repo.short(j.h)}  ${j.src} -> ${j.dst}` : ` + ${repo.short(old)}...${repo.short(j.h)} ${j.src} -> ${j.dst} (forced update)`) : ` * [new ${j.tag ? 'tag' : 'branch'}]${j.tag ? '   ' : ''}      ${j.src} -> ${j.dst}`);
    if (setUp && !j.tag) track(repo, j.src, remote, j.dst);
  }
  repo.save('push'); ctx.world.emit('hub', { op: 'push', key });
  if (!rows.length) { ctx.err('Everything up-to-date\n'); if (setUp && jobs[0]) ctx.out(`branch '${jobs[0].src}' set up to track '${remote}/${jobs[0].dst}'.\n`); return 0; }
  if (sent) ctx.err(`Enumerating objects: ${sent}, done.\nCounting objects: 100% (${sent}/${sent}), done.\nWriting objects: 100% (${sent}/${sent}), ${sent * 210} bytes, done.\nTotal ${sent} (delta 0), reused 0 (delta 0), pack-reused 0\n`);
  ctx.err(`To ${url}\n${rows.join('\n')}\n`);
  if (bad) { ctx.err(`error: failed to push some refs to '${url}'\n` + (bad === 'fetch first' ? "hint: Updates were rejected because the remote contains work that you do not\nhint: have locally. This is usually caused by another repository pushing to\nhint: the same ref. If you want to integrate the remote changes, use\nhint: 'git pull' before pushing again.\n" : "hint: Updates were rejected because the tip of your current branch is behind\nhint: its remote counterpart. If you want to integrate the remote changes,\nhint: use 'git pull' before pushing again.\n") + "hint: See the 'Note about fast-forwards' in 'git push --help' for details.\n"); return 1; }
  if (setUp) for (const j of jobs) if (!j.tag && !j.del) ctx.out(`branch '${j.src}' set up to track '${remote}/${j.dst}'.\n`);
};
cmds.clone = async (ctx) => {
  const { flags, rest } = parseArgs(ctx.args, { takes: ['b', 'branch', 'depth', 'o'] }), [url, dir] = rest;
  if (!url) die('fatal: You must specify a repository to clone.', 129);
  const name = dir ?? url.replace(/\/$/, '').split(/[/:]/).pop().replace(/\.git$/, ''), root = resolve(ctx.cwd, name), old = ctx.world.fs.node(root);
  if (old && (old.t === 'f' || Object.keys(old.kids).length)) die(`fatal: destination path '${name}' already exists and is not an empty directory.`);
  ctx.err(`Cloning into '${name}'...\n`);
  await ctx.wait(800);
  const { server } = connect(ctx, url), heads = server.branches(), b = flags.b ?? flags.branch ?? (server.branch && heads.includes(server.branch) ? server.branch : heads[0]);
  if (heads.length && !heads.includes(b)) die(`fatal: Remote branch ${b} not found in upstream origin`);
  const repo = Repo.init(ctx.world, root, b ?? 'main'), n = copyObjects(server, repo, heads.map((x) => server.s.refs['refs/heads/' + x]));
  repo.s.config['remote.origin.url'] = url; repo.s.config['remote.origin.fetch'] = '+refs/heads/*:refs/remotes/origin/*';
  for (const x of heads) repo.s.refs['refs/remotes/origin/' + x] = server.s.refs['refs/heads/' + x];
  for (const t of server.tags()) repo.s.refs['refs/tags/' + t] = server.s.refs['refs/tags/' + t];
  if (!heads.length) ctx.err('warning: You appear to have cloned an empty repository.\n');
  else { const h = server.s.refs['refs/heads/' + b]; repo.hardReset(repo.commit(h).tree); repo.setHead(h, `clone: from ${url}`); repo.s.originHead = b; track(repo, b, 'origin', b); ctx.err(`remote: Enumerating objects: ${n}, done.\nremote: Counting objects: 100% (${n}/${n}), done.\nremote: Total ${n} (delta 0), reused ${n} (delta 0), pack-reused 0\nReceiving objects: 100% (${n}/${n}), done.\n`); }
  repo.save('clone');
};
cmds.clone.anywhere = true;
export const gitCommands = Object.keys(cmds);
