import { normalize, dirname, basename, join, resolve, isInside, fromWindows } from './paths.js';
import { clone } from '../core/util.js';

export class FsError extends Error {
  constructor(code, path) { super(`${code}: ${path}`); this.code = code; this.path = path; }
}
export const makeDir = (over = {}) => ({ t: 'd', kids: {}, mode: 0o755, own: 'learner', grp: 'learner', mt: 0, ...over });
export const makeFile = (data = '', over = {}) => ({ t: 'f', data, mode: 0o644, own: 'learner', grp: 'learner', mt: 0, ...over });

/** The stored tree. Knows nothing about users or the current directory; paths are absolute. */
export class Vfs {
  constructor(root, { emit = () => {}, now = Date.now } = {}) {
    this.root = root ?? makeDir({ own: 'root', grp: 'root' });
    this.emit = emit;
    this.now = now;
  }
  node(path) {
    let n = this.root;
    for (const part of normalize(path).split('/').filter(Boolean)) {
      if (n?.t !== 'd' || !Object.hasOwn(n.kids, part)) return null;
      n = n.kids[part];
    }
    return n;
  }
  exists(p) { return !!this.node(p); }
  isDir(p) { return this.node(p)?.t === 'd'; }
  isFile(p) { return this.node(p)?.t === 'f'; }
  #need(p, type) {
    const n = this.node(p);
    if (!n) throw new FsError('ENOENT', p);
    if (type === 'd' && n.t !== 'd') throw new FsError('ENOTDIR', p);
    if (type === 'f' && n.t !== 'f') throw new FsError('EISDIR', p);
    return n;
  }
  read(p) { return this.#need(p, 'f').data; }
  list(p) { return Object.keys(this.#need(p, 'd').kids).sort(); }
  #put(p, node) {
    const dir = this.node(dirname(p));
    if (!dir) throw new FsError('ENOENT', p);
    if (dir.t !== 'd') throw new FsError('ENOTDIR', p);
    const name = basename(p);
    if (name === '__proto__') throw new FsError('EINVAL', p);
    dir.kids[name] = node;
    dir.mt = this.now();
  }
  write(p, data, over = {}) {
    const n = this.node(p);
    if (n?.t === 'd') throw new FsError('EISDIR', p);
    if (n) { n.data = data; n.mt = this.now(); Object.assign(n, over); }
    else this.#put(p, makeFile(data, { mt: this.now(), ...over }));
    this.emit('fs', { op: n ? 'write' : 'create', path: normalize(p) });
  }
  mkdir(p, { parents = false, ...over } = {}) {
    p = normalize(p);
    const n = this.node(p);
    if (n) {
      if (parents && n.t === 'd') return;
      throw new FsError('EEXIST', p);
    }
    if (parents && !this.exists(dirname(p))) this.mkdir(dirname(p), { parents, ...over });
    this.#put(p, makeDir({ mt: this.now(), ...over }));
    this.emit('fs', { op: 'mkdir', path: p });
  }
  remove(p, { recursive = false } = {}) {
    p = normalize(p);
    const n = this.#need(p);
    if (n.t === 'd' && !recursive && Object.keys(n.kids).length) throw new FsError('ENOTEMPTY', p);
    const dir = this.node(dirname(p));
    delete dir.kids[basename(p)];
    dir.mt = this.now();
    this.emit('fs', { op: 'remove', path: p });
  }
  copy(from, to) {
    const n = this.#need(from);
    if (n.t === 'd' && isInside(normalize(to), normalize(from))) throw new FsError('EINVAL', to);
    const c = clone(n);
    c.mt = this.now();
    this.#put(to, c);
    this.emit('fs', { op: 'copy', path: normalize(to), from: normalize(from) });
  }
  move(from, to) {
    from = normalize(from); to = normalize(to);
    if (from === to) return;
    const n = this.#need(from);
    if (n.t === 'd' && isInside(to, from)) throw new FsError('EINVAL', to);
    this.#put(to, n);
    delete this.node(dirname(from)).kids[basename(from)];
    this.emit('fs', { op: 'move', path: to, from });
  }
  /** Depth-first walk. The callback returns false to skip a directory's contents. */
  walk(p, fn) {
    const visit = (path, node) => {
      if (fn(path, node) === false || node.t !== 'd') return;
      for (const k of Object.keys(node.kids).sort()) visit(join(path, k), node.kids[k]);
    };
    const n = this.node(p);
    if (n) visit(normalize(p), n);
  }
  /** Creates many files at once from { 'path/file': 'content', 'dir/': null }. */
  plant(base, files, over = {}) {
    for (const [name, data] of Object.entries(files)) {
      const p = join(base, name);
      if (data === null) this.mkdir(p, { parents: true, ...over });
      else { this.mkdir(dirname(p), { parents: true, ...over }); this.write(p, data, over); }
    }
  }
}

/** What a running command sees: relative paths, the current user's permissions, Windows path rules. */
export class FsView {
  constructor(vfs, { cwd, user, windows }) { Object.assign(this, { vfs, cwd, user, windows }); }
  abs(p) {
    if (p === undefined || p === null) throw new FsError('EARG', '');
    if (this.windows) p = fromWindows(p);
    const full = resolve(this.cwd, p);
    return this.windows ? this.#realCase(full) : full;
  }
  #realCase(p) {                         // Windows file names ignore case
    let at = '';
    for (const part of p.split('/').filter(Boolean)) {
      const kids = this.vfs.node(at || '/')?.kids;
      const hit = kids && (Object.hasOwn(kids, part) ? part : Object.keys(kids).find((k) => k.toLowerCase() === part.toLowerCase()));
      at += '/' + (hit ?? part);
    }
    return at || '/';
  }
  can(node, what) {
    if (this.user === 'root' || !node) return true;
    const bit = { r: 4, w: 2, x: 1 }[what];
    const shift = node.own === this.user ? 6 : node.grp === this.user ? 3 : 0;
    return !!((node.mode >> shift) & bit);
  }
  #writableParent(p) {
    const parent = this.vfs.node(dirname(p));
    if (parent && !this.can(parent, 'w')) throw new FsError('EACCES', p);
  }
  node(p) { return this.vfs.node(this.abs(p)); }
  exists(p) { return !!this.node(p); }
  isDir(p) { return this.node(p)?.t === 'd'; }
  isFile(p) { return this.node(p)?.t === 'f'; }
  read(p) {
    const full = this.abs(p), n = this.vfs.node(full);
    if (n?.t === 'f' && !this.can(n, 'r')) throw new FsError('EACCES', p);
    const data = this.vfs.read(full);
    this.vfs.emit('read', { path: full });
    return data;
  }
  list(p = '.') {
    const full = this.abs(p), n = this.vfs.node(full);
    if (n?.t === 'd' && !this.can(n, 'r')) throw new FsError('EACCES', p);
    let names = this.vfs.list(full);
    if (full === '/') names = names.filter((k) => !n.kids[k].os || n.kids[k].os === (this.windows ? 'win' : 'nix'));
    this.vfs.emit('read', { path: full, dir: true });
    return names;
  }
  shownName(full, name) { return this.windows && full === '/' && name === 'home' ? 'Users' : name; }
  write(p, data, over) {
    const full = this.abs(p), n = this.vfs.node(full);
    if (n) { if (!this.can(n, 'w')) throw new FsError('EACCES', p); } else this.#writableParent(full);
    this.vfs.write(full, data, n ? over : { own: this.user, grp: this.user, ...over });
  }
  mkdir(p, opt = {}) {
    const full = this.abs(p);
    let up = dirname(full);
    while (!this.vfs.exists(up)) up = dirname(up);
    if (!this.vfs.exists(full) && !this.can(this.vfs.node(up), 'w')) throw new FsError('EACCES', p);
    this.vfs.mkdir(full, { own: this.user, grp: this.user, ...opt });
  }
  remove(p, opt) { const full = this.abs(p); if (this.vfs.exists(full)) this.#writableParent(full); this.vfs.remove(full, opt); }
  copy(a, b) { const to = this.abs(b); this.#writableParent(to); this.vfs.copy(this.abs(a), to); }
  move(a, b) { const from = this.abs(a), to = this.abs(b); this.#writableParent(from); this.#writableParent(to); this.vfs.move(from, to); }
}
