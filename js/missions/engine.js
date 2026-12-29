// One engine for missions, debugging cases, challenges and lesson practice.
// Goals are questions about the world, asked again after every command. Typed text is never compared.
import { World } from '../core/world.js';
import { Emitter } from '../core/events.js';
import { Builder, full } from './builder.js';
import { Repo } from '../git/repo.js';
import { hubRepo } from '../git/hub.js';
import { installed } from '../npm/npm.js';
import { join } from '../filesystem/paths.js';

/** What a goal may ask. */
export class Query {
  constructor(world, seen, shells) { this.w = world; this.seen = seen; this.shells = shells; }
  exists(p) { return this.w.fs.exists(full(p)); }
  isDir(p) { return this.w.fs.isDir(full(p)); }
  isFile(p) { return this.w.fs.isFile(full(p)); }
  read(p) { return this.isFile(p) ? this.w.fs.read(full(p)) : ''; }
  list(p) { return this.isDir(p) ? this.w.fs.list(full(p)) : []; }
  mode(p) { return this.w.fs.node(full(p))?.mode & 0o777; }
  json(p) { try { return JSON.parse(this.read(p)); } catch { return null; } }
  pkg(dir) { return this.json(dir + '/package.json'); }
  installed(dir, name) { const have = installed(this.w.fs, full(dir)); return name ? have['node_modules/' + name] ?? null : Object.keys(have).length > 0; }
  /** Every dependency in package.json is present in node_modules. */
  complete(dir) { const p = this.pkg(dir), have = p && installed(this.w.fs, full(dir)); return !!p && Object.keys({ ...p.dependencies, ...p.devDependencies }).every((n) => have['node_modules/' + n]); }
  repo(dir) { const n = this.w.fs.node(join(full(dir), '.git')); return n?.repo ? new Repo(this.w, n.repo, full(dir)) : null; }
  commits(dir, ref = 'HEAD') { const r = this.repo(dir), h = r?.resolve(ref); return h ? r.history([h]).map((x) => r.commit(x)) : []; }
  /** Text of a file in a commit, or null. */
  at(dir, path, ref = 'HEAD') { const r = this.repo(dir), c = r?.commit(r.resolve(ref)); return c?.tree[path] ? r.blob(c.tree[path].h) : null; }
  clean(dir) { const r = this.repo(dir); if (!r) return false; const s = r.status(); return !s.staged.length && !s.unstaged.length && !s.untracked.length && !s.conflicts.length; }
  hub(key) { return hubRepo(this.w, key); }
  /** Does the server branch point at the same commit as the local one? */
  pushed(dir, key, branch = 'main') { const r = this.repo(dir), h = this.hub(key); return !!r && !!h && !!r.s.refs['refs/heads/' + branch] && r.s.refs['refs/heads/' + branch] === h.s.refs['refs/heads/' + branch]; }
  server(dir) { return this.w.local.procs.find((p) => p.port && p.cwd && (p.cwd === full(dir) || p.cwd.startsWith(full(dir) + '/'))) ?? null; }
  get cwds() { return this.shells().map((s) => s.cwd); }
  here(p) { return this.cwds.includes(full(p)); }
  visited(p) { return this.seen.cd.has(full(p)) || this.here(p); }
  hasRead(p) { return this.seen.read.has(full(p)); }
  listed(p) { return this.seen.dir.has(full(p)); }
  inspected(what) { return this.seen.inspect.has(what); }
  /** A command that ran in this scenario. `ok` limits it to commands that succeeded. */
  ran(re, { ok = true } = {}) { return this.w.log.some((l) => re.test(l.line) && (!ok || l.code === 0)); }
  failedWith(re) { return this.w.log.some((l) => l.code && re.test(l.error)); }
  printed(re) { return this.seen.output.some((t) => re.test(t)); }
}

export class Scenario {
  static async start(def, { now = Date.now } = {}) {
    const world = new World(null, { clock: now }), b = new Builder(world);
    if (def.start === 'garden') await b.garden();
    await def.setup?.(b);
    world.data.offset = 0; world.data.log = [];
    return new Scenario(def, world, b.cwd);
  }
  constructor(def, world, cwd) {
    this.def = def; this.world = world; this.cwd = cwd; this.shells = []; this.events = new Emitter();
    this.done = new Set(); this.clues = new Set(); this.hints = 0; this.mistakes = 0; this.finished = false;
    this.seen = { read: new Set(), dir: new Set(), inspect: new Set(), cd: new Set(), output: [] };
    this.q = new Query(world, this.seen, () => this.shells);
    world.events.on('read', (e) => (e.dir ? this.seen.dir : this.seen.read).add(e.path));
    world.events.on('inspect', (e) => this.seen.inspect.add(e.what));
    world.events.on('cd', (e) => this.seen.cd.add(e.path));
    world.events.on('command', (e) => { if (e.code && e.code !== 130) this.mistakes++; this.check(); });
    world.events.on('edited', () => this.check());
    world.events.on('proc', () => this.check());
    world.events.on('hub', () => this.check());
  }
  attach(shell) { this.shells.push(shell); shell.cwd = this.cwd; this.check(true); return shell; }
  detach(shell) { this.shells = this.shells.filter((s) => s !== shell); }
  heard(text) { if (this.def.listens) { this.seen.output.push(text); if (this.seen.output.length > 200) this.seen.output.shift(); } }

  /** Looks at the world and ticks goals. A goal stays ticked unless it is marked live. */
  check(quiet = false) {
    if (this.finished) return;
    const fresh = [];
    for (const c of this.def.clues ?? []) if (!this.clues.has(c.id) && safe(() => c.seen(this.q))) { this.clues.add(c.id); fresh.push({ clue: c }); }
    for (const [i, g] of this.def.goals.entries()) {
      const ok = safe(() => g.check(this.q)), was = this.done.has(i);
      if (ok && !was && (!g.after || g.after.every((x) => this.done.has(this.def.goals.findIndex((y) => y.id === x))))) { this.done.add(i); fresh.push({ goal: g }); } else if (!ok && was && g.live) { this.done.delete(i); fresh.push({ undone: g }); }
    }
    if (!quiet || fresh.length) this.events.emit('progress', fresh);
    if (this.done.size === this.def.goals.length) { this.finished = !this.def.cause; this.events.emit(this.def.cause ? 'fixed' : 'complete', this.result()); }
  }
  hint() { if (this.hints < (this.def.hints?.length ?? 0)) this.hints++; return this.def.hints.slice(0, this.hints); }
  /** The root-cause question at the end of a debugging case. */
  answerCause(i) { const right = i === this.def.cause.answer; if (right) { this.finished = true; this.events.emit('complete', this.result()); } else this.wrongCause = (this.wrongCause ?? 0) + 1; return right; }
  /** XP: each hint costs a tenth, never more than half. Clues in debugging cases earn a little extra. */
  result() {
    const base = this.def.xp ?? 50, cut = Math.min(0.5, this.hints * 0.1);
    return { id: this.def.id, xp: Math.round(base * (1 - cut)) + this.clues.size * 2, base, hints: this.hints, mistakes: this.mistakes, clues: this.clues.size };
  }
}
const safe = (fn) => { try { return !!fn(); } catch { return false; } };
