// One repository: history, staging area and branches, plus its link to the working folder.
import { hashBlob, hashTree, hashCommit } from './sha1.js';
import { parseIgnore, matchIgnore } from './ignore.js';
import { mergeTrees } from './merge.js';
import { join, dirname, isInside } from '../filesystem/paths.js';
import { zone } from '../terminal/commands/format.js';
import { clone } from '../core/util.js';

export const newState = (branch = 'main', bare = false) => ({ bare, objects: {}, refs: {}, head: { ref: 'refs/heads/' + branch }, index: {}, conflicts: {}, config: {}, stash: [], reflog: [], merge: null, revert: null });
const cache = new WeakMap();
const blobOf = (node) => { const c = cache.get(node); if (c && c.data === node.data) return c.h; const h = hashBlob(node.data); cache.set(node, { data: node.data, h }); return h; };
export const parseIni = (text) => {
  const out = {}; let sec = '';
  for (const raw of text.split('\n')) {
    const l = raw.trim(); let m;
    if ((m = /^\[(\w+)(?:\s+"(.*)")?\]$/.exec(l))) sec = m[1].toLowerCase() + (m[2] !== undefined ? '.' + m[2] : '');
    else if ((m = /^([\w-]+)\s*=\s*(.*)$/.exec(l))) out[`${sec}.${m[1].toLowerCase()}`] = m[2].replace(/^"(.*)"$/, '$1');
  }
  return out;
};
export const toIni = (cfg) => {
  const secs = new Map();
  for (const [k, v] of Object.entries(cfg)) { const p = k.split('.'), key = p.pop(), name = p.length > 1 ? `[${p[0]} "${p.slice(1).join('.')}"]` : `[${p[0]}]`; if (!secs.has(name)) secs.set(name, []); secs.get(name).push(`\t${key} = ${v}`); }
  return [...secs].map(([n, l]) => `${n}\n${l.join('\n')}\n`).join('');
};

export class Repo {
  constructor(world, state, root = null) { this.world = world; this.s = state; this.root = root; }
  /** Looks for .git in this folder and every folder above it. */
  static find(world, cwd) {
    for (let d = cwd; ; d = dirname(d)) {
      const n = world.fs.node(join(d, '.git'));
      if (n?.repo) return new Repo(world, n.repo, d);
      if (d === '/') return null;
    }
  }
  static init(world, root, branch) {
    world.fs.mkdir(join(root, '.git'), { parents: true });
    const node = world.fs.node(join(root, '.git'));
    node.repo ??= newState(branch);
    const r = new Repo(world, node.repo, root);
    r.save('init');
    return r;
  }
  /** Writes the readable files in .git and tells the interface. */
  save(op) {
    const { s, world } = this;
    if (this.root) {
      const git = join(this.root, '.git'), fs = world.fs, emit = fs.emit;
      fs.emit = () => {};
      fs.write(join(git, 'HEAD'), s.head.ref ? `ref: ${s.head.ref}\n` : s.head.hash + '\n');
      fs.write(join(git, 'config'), '[core]\n\trepositoryformatversion = 0\n\tfilemode = true\n' + toIni(s.config));
      if (fs.exists(join(git, 'refs'))) fs.remove(join(git, 'refs'), { recursive: true });
      for (const d of ['refs/heads', 'refs/tags', 'objects']) fs.mkdir(join(git, d), { parents: true });
      for (const [r, h] of Object.entries(s.refs)) { fs.mkdir(dirname(join(git, r)), { parents: true }); fs.write(join(git, r), h + '\n'); }
      fs.emit = emit;
    }
    world.emit('git', { op, root: this.root });
  }
  config(key) {
    const f = this.world.fs.node(join(this.world.local.home, '.gitconfig'));
    return this.s.config[key] ?? (f?.t === 'f' ? parseIni(f.data)[key] : undefined);
  }

  // --- objects ---
  putBlob(text) { const h = hashBlob(text); this.s.objects[h] ??= { t: 'b', d: text }; return h; }
  blob(h) { return this.s.objects[h]?.d ?? ''; }
  commit(h) { return this.s.objects[h]; }
  putCommit({ tree, parents, msg, name, email, at = this.world.now(), ct }) {
    const c = { t: 'c', tree: clone(tree), treeHash: hashTree(tree), parents, msg: msg.trim(), name, email, at: Math.floor(at / 1000) * 1000, tz: zone(new Date(at)) };
    if (ct && Math.floor(ct / 1000) !== Math.floor(at / 1000)) c.ct = Math.floor(ct / 1000) * 1000;   // amended or picked: written later than authored
    const h = hashCommit(c);
    this.s.objects[h] = c;
    return h;
  }

  // --- refs ---
  get branch() { return this.s.head.ref?.replace('refs/heads/', '') ?? null; }
  get head() { return this.s.head.ref ? this.s.refs[this.s.head.ref] ?? null : this.s.head.hash; }
  get headTree() { return this.commit(this.head)?.tree ?? {}; }
  setHead(h, why) {
    const old = this.head;
    if (this.s.head.ref) this.s.refs[this.s.head.ref] = h; else this.s.head = { hash: h };
    this.log(old, h, why);
  }
  log(from, to, why) { this.s.reflog.unshift({ from, to, why }); this.s.reflog.length = Math.min(this.s.reflog.length, 100); }
  branches() { return Object.keys(this.s.refs).filter((r) => r.startsWith('refs/heads/')).map((r) => r.slice(11)).sort(); }
  remoteBranches() { return Object.keys(this.s.refs).filter((r) => r.startsWith('refs/remotes/')).map((r) => r.slice(13)).sort(); }
  tags() { return Object.keys(this.s.refs).filter((r) => r.startsWith('refs/tags/')).map((r) => r.slice(10)).sort(); }
  /** Turns HEAD~1, main, origin/main, a tag or a short ID into a full commit ID. */
  resolve(name) {
    if (!name) return null;
    const m = /^(.*?)((?:[~^]\d*)*)$/.exec(name), base = m[1] || 'HEAD';
    let h = base === 'HEAD' || base === '@' ? this.head : base === 'ORIG_HEAD' ? this.s.orig ?? null : base === 'MERGE_HEAD' ? this.s.merge?.head ?? null : null;
    const at = /^(?:HEAD)?@\{(\d+)\}$/.exec(base), st = /^stash(?:@\{(\d+)\})?$/.exec(base);
    if (at) h = +at[1] === 0 ? this.head : this.s.reflog[at[1]]?.to ?? null;
    if (st) h = this.s.stash[st[1] ?? 0]?.h ?? null;
    h ??= this.s.refs['refs/tags/' + base] ?? this.s.refs['refs/heads/' + base] ?? this.s.refs['refs/remotes/' + base] ?? this.s.refs[base] ?? null;
    if (!h && /^[0-9a-f]{4,40}$/.test(base)) { const hits = Object.keys(this.s.objects).filter((k) => k.startsWith(base) && this.s.objects[k].t === 'c'); if (hits.length === 1) h = hits[0]; }
    for (const step of m[2].match(/[~^]\d*/g) ?? []) {
      const n = step.length > 1 ? +step.slice(1) : 1;
      if (step[0] === '~') for (let i = 0; i < n; i++) h = this.commit(h)?.parents[0] ?? null;
      else if (n > 0) h = this.commit(h)?.parents[n - 1] ?? null;
      if (!h) return null;
    }
    return h;
  }
  short(h) { return h?.slice(0, 7) ?? ''; }
  upstream(b = this.branch) {
    const remote = this.s.config[`branch.${b}.remote`], ref = this.s.config[`branch.${b}.merge`];
    return remote && ref ? { remote, name: ref.replace('refs/heads/', ''), ref: `refs/remotes/${remote}/${ref.replace('refs/heads/', '')}`, shown: `${remote}/${ref.replace('refs/heads/', '')}` } : null;
  }

  // --- history ---
  ancestors(h) {
    const seen = new Set(), todo = [h].filter(Boolean);
    while (todo.length) { const x = todo.pop(); if (seen.has(x) || !this.commit(x)) continue; seen.add(x); todo.push(...this.commit(x).parents); }
    return seen;
  }
  isAncestor(a, b) { return this.ancestors(b).has(a); }
  mergeBase(a, b) {
    const A = this.ancestors(a), common = [...this.ancestors(b)].filter((x) => A.has(x));
    return common.find((x) => !common.some((y) => y !== x && this.isAncestor(x, y))) ?? null;
  }
  /** Newest first, and never a parent before its child. */
  history(starts, stop = [], topo = false) {
    const hide = new Set(stop.flatMap((h) => [...this.ancestors(h)])), all = new Set(starts.flatMap((h) => [...this.ancestors(h)]).filter((h) => !hide.has(h)));
    const kids = new Map([...all].map((h) => [h, 0]));
    for (const h of all) for (const p of this.commit(h).parents) if (kids.has(p)) kids.set(p, kids.get(p) + 1);
    const time = (h) => this.commit(h).ct ?? this.commit(h).at, ready = [...all].filter((h) => !kids.get(h)).sort((a, b) => time(b) - time(a)), out = [];
    if (topo) {                                          // --graph: finish one line of work before the next
      ready.reverse();
      while (ready.length) { const h = ready.pop(); out.push(h); for (const p of this.commit(h).parents) if (kids.has(p)) { kids.set(p, kids.get(p) - 1); if (!kids.get(p)) ready.push(p); } }
      return out;
    }
    while (ready.length) {
      ready.sort((a, b) => time(b) - time(a));
      const h = ready.shift(); out.push(h);
      for (const p of [...this.commit(h).parents].reverse()) if (kids.has(p)) { kids.set(p, kids.get(p) - 1); if (!kids.get(p)) ready.unshift(p); }
    }
    return out;
  }
  aheadBehind(a, b) { return { ahead: this.history([a], [b]).length, behind: this.history([b], [a]).length }; }

  // --- working folder ---
  rel(path) { return path === this.root ? '' : path.slice(this.root === '/' ? 1 : this.root.length + 1); }
  /** Reads the working folder: tracked and untracked files, skipping what .gitignore hides. */
  scan() {
    const files = {}, untracked = [], ignored = [], tracked = new Set([...Object.keys(this.s.index), ...Object.keys(this.s.conflicts)]);
    const inTracked = (dir) => { for (const t of tracked) if (t.startsWith(dir + '/')) return true; return false; };
    const visit = (node, dir, rules) => {
      const ig = node.kids['.gitignore'];
      if (ig?.t === 'f') rules = [...rules, ...parseIgnore(ig.data, dir)];
      for (const k of Object.keys(node.kids).sort()) {
        const n = node.kids[k], p = dir ? dir + '/' + k : k;
        if (k === '.git') continue;
        const rule = matchIgnore(rules, p, n.t === 'd'), hide = rule && !rule.neg;
        if (n.t === 'f') {
          if (tracked.has(p)) files[p] = { h: blobOf(n), m: n.mode & 0o100 ? '100755' : '100644' };
          else if (hide) ignored.push(p); else { files[p] = { h: blobOf(n), m: n.mode & 0o100 ? '100755' : '100644' }; untracked.push(p); }
        } else if (n.kids['.git']?.repo) untracked.push(p + '/');
        else if (hide && !inTracked(p)) ignored.push(p + '/');
        else visit(n, p, rules);
      }
    };
    const root = this.world.fs.node(this.root);
    if (root) visit(root, '', []);
    return { files, untracked, ignored };
  }
  ignoreRule(rel, isDir) {
    let rules = [], node = this.world.fs.node(this.root), dir = '';
    const parts = rel.split('/');
    for (let i = 0; i < parts.length; i++) {
      const ig = node?.kids?.['.gitignore'];
      if (ig?.t === 'f') rules = [...rules, ...parseIgnore(ig.data, dir)];
      const p = parts.slice(0, i + 1).join('/'), last = i === parts.length - 1, r = matchIgnore(rules, p, last ? isDir : true);
      if (r && !r.neg) return r;
      if (last) return r;
      dir = p; node = node?.kids?.[parts[i]];
    }
    return null;
  }
  static compare(a, b) {
    const out = [];
    for (const p of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      if (!a[p]) out.push({ p, k: 'A', to: b[p] }); else if (!b[p]) out.push({ p, k: 'D', from: a[p] }); else if (a[p].h !== b[p].h || a[p].m !== b[p].m) out.push({ p, k: 'M', from: a[p], to: b[p] });
    }
    return out;
  }
  /** Pairs a deletion with an addition of the same content and calls it a rename. */
  static renames(list) {
    const dels = list.filter((c) => c.k === 'D'), out = [];
    for (const c of list) {
      if (c.k === 'A') { const i = dels.findIndex((d) => d.from.h === c.to.h && !d.used); if (i >= 0 && c.to.h !== 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391') { dels[i].used = true; out.push({ p: c.p, k: 'R', old: dels[i].p, from: dels[i].from, to: c.to }); continue; } }
      out.push(c);
    }
    return out.filter((c) => !c.used).sort((a, b) => ((a.old ?? a.p) < (b.old ?? b.p) ? -1 : 1));
  }
  status() {
    const { files, untracked, ignored } = this.scan(), { index, conflicts } = this.s;
    const work = Object.fromEntries(Object.entries(files).filter(([p]) => index[p]));
    const folded = [];
    const tracked = [...Object.keys(index), ...Object.keys(conflicts)];
    for (const p of untracked) {
      const parts = p.replace(/\/$/, '').split('/'); let shown = p;
      for (let i = 1; i < parts.length; i++) { const d = parts.slice(0, i).join('/') + '/'; if (!tracked.some((t) => t.startsWith(d))) { shown = d; break; } }
      if (!folded.includes(shown)) folded.push(shown);
    }
    const headTree = Object.fromEntries(Object.entries(this.headTree).filter(([p]) => !conflicts[p]));
    return {
      staged: Repo.renames(Repo.compare(headTree, index)), unstaged: Repo.compare(index, work), untracked: folded, untrackedFiles: untracked, ignored,
      conflicts: Object.entries(conflicts).map(([p, c]) => ({ p, kind: c.kind })), files,
    };
  }
  get clean() { const s = this.status(); return !s.staged.length && !s.unstaged.length && !s.conflicts.length; }

  writeFile(rel, f) {
    const p = join(this.root, rel), fs = this.world.fs;
    fs.mkdir(dirname(p), { parents: true });
    fs.write(p, this.blob(f.h), { mode: f.m === '100755' ? 0o755 : 0o644 });
  }
  deleteFile(rel) {
    const fs = this.world.fs; let p = join(this.root, rel);
    if (fs.exists(p)) fs.remove(p, { recursive: true });
    while ((p = dirname(p)) !== this.root && isInside(p, this.root) && fs.isDir(p) && !fs.list(p).length) fs.remove(p);
  }
  stage(rel) {
    const n = this.world.fs.node(join(this.root, rel));
    delete this.s.conflicts[rel];
    if (n?.t === 'f') this.s.index[rel] = { h: this.putBlob(n.data), m: n.mode & 0o100 ? '100755' : '100644' }; else delete this.s.index[rel];
  }
  /** Files that would be lost by moving to another snapshot. */
  blockers(target) {
    const { files, untracked } = this.scan(), head = this.headTree, idx = this.s.index, dirty = [], loose = [];
    for (const { p } of Repo.compare(head, target)) {
      const same = (a, b) => a?.h === b?.h;
      if (untracked.includes(p)) { if (target[p] && !same(files[p], target[p])) loose.push(p); continue; }
      if ((!same(idx[p], head[p]) || !same(files[p], idx[p])) && !(same(files[p], target[p]) && same(idx[p], target[p]))) dirty.push(p);
    }
    return { dirty, loose };
  }
  /** Moves the folder and staging area from the current commit to a snapshot, leaving other edits alone. */
  moveTo(target) {
    for (const { p, k } of Repo.compare(this.headTree, target)) {
      if (k === 'D') { this.deleteFile(p); delete this.s.index[p]; } else { this.writeFile(p, target[p]); this.s.index[p] = { ...target[p] }; }
    }
  }
  hardReset(target) {
    for (const p of new Set([...Object.keys(this.headTree), ...Object.keys(this.s.index), ...Object.keys(this.s.conflicts)])) if (!target[p]) this.deleteFile(p);
    for (const [p, f] of Object.entries(target)) { const n = this.world.fs.node(join(this.root, p)); if (n?.t !== 'f' || n.data !== this.blob(f.h)) this.writeFile(p, f); }
    this.s.index = clone(target); this.s.conflicts = {}; this.s.merge = null; this.s.revert = null;
  }
  merge3(base, ours, theirs, labels) { return mergeTrees((h) => this.blob(h), (t) => this.putBlob(t), base, ours, theirs, labels); }
  /** Puts the result of a merge into the folder and staging area. */
  applyMerge(res) {
    const before = { ...this.s.index };
    for (const p of Object.keys(before)) if (!res.files[p] && !res.conflicts[p]) this.deleteFile(p);
    for (const [p, f] of Object.entries(res.files)) if (before[p]?.h !== f.h) this.writeFile(p, f);
    for (const [p, c] of Object.entries(res.conflicts)) { const at = join(this.root, p); this.world.fs.mkdir(dirname(at), { parents: true }); this.world.fs.write(at, c.text); }
    this.s.index = clone(res.files);
    this.s.conflicts = Object.fromEntries(Object.entries(res.conflicts).map(([p, c]) => [p, { b: c.b ?? null, o: c.o ?? null, t: c.t ?? null, kind: c.kind }]));
  }
}
