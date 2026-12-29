// Draws the real state of the repository: working folder, staging area, commits, branches, remote.
import { h, fill, icon, ansi } from '../components/dom.js';
import { Repo } from '../git/repo.js';
import { patch, stat, changesOf, gitDate } from '../git/print.js';
import { keyFromUrl, hubRepo } from '../git/hub.js';
import { color } from '../terminal/ansi.js';
import { join } from '../filesystem/paths.js';

const LANES = ['var(--plum)', 'var(--leaf)', 'var(--sun)', 'var(--rose)', 'var(--sky-ink)'];
const ROW = 46, X0 = 18, DX = 20;

/** Gives every commit a row and a lane. */
export function layout(repo, tips, limit = 40) {
  const list = repo.history(tips, [], true).slice(0, limit), pos = new Map(), lanes = [];
  list.forEach((hash, row) => {
    let lane = lanes.indexOf(hash); if (lane < 0) { lane = lanes.indexOf(null); if (lane < 0) lane = lanes.length; }
    lanes.forEach((x, i) => { if (x === hash) lanes[i] = null; });
    pos.set(hash, { row, lane });
    repo.commit(hash).parents.forEach((p, i) => { const had = lanes.indexOf(p); if (had >= 0) { if (i === 0 && had > lane) lanes[lane] = p; return; } if (i === 0) lanes[lane] = p; else { const free = lanes.indexOf(null); if (free >= 0 && free !== lane) lanes[free] = p; else lanes.push(p); } });
  });
  return { list, pos, width: Math.max(1, ...[...pos.values()].map((p) => p.lane + 1)) };
}

export class GitView {
  constructor(world, where) { this.world = world; this.where = where; this.seen = new Set(); this.sel = null; this.el = h('div.stack'); }
  update() {
    const repo = Repo.find(this.world, this.where()); this.repo = repo;
    if (!repo) { fill(this.el, h('p.empty', 'This folder is not a Git repository yet. Run ', h('code', 'git init'), ' in your project, or ', h('code', 'cd'), ' into one, and its history appears here.')); return; }
    const st = repo.status(), s = repo.s;
    fill(this.el, this.#head(repo, st), this.#zones(st), s.stash.length ? h('div.zone', h('h4', `Stash (${s.stash.length})`), h('ul', s.stash.map((x) => h('li', h('button.gfile', { onclick: () => this.pick({ commit: x.h, stash: x }) }, h('span', x.msg)))))) : null, h('div', h('h4', 'History'), this.#graph(repo)), this.#remote(repo), this.#detail(repo));
  }
  #head(repo, st) {
    const u = repo.upstream(), tip = u && repo.s.refs[u.ref], ab = tip && repo.head ? repo.aheadBehind(repo.head, tip) : null;
    return h('div.row', h('span.tag', icon('branch'), ' ', repo.branch ?? 'detached HEAD'), repo.s.merge && h('span.tag.rose', 'merge in progress'), !st.staged.length && !st.unstaged.length && !st.untracked.length && !st.conflicts.length && h('span.tag.green', 'clean'), ab && h('span.tag.sky', ab.ahead || ab.behind ? [ab.ahead && `${ab.ahead} to push`, ab.behind && `${ab.behind} to pull`].filter(Boolean).join(', ') : `level with ${u.shown}`));
  }
  #zones(st) {
    const mark = { M: 'changed', D: 'deleted', A: 'new', R: 'renamed' }, file = (p, k, zone, cls = '') => h('li', h('button.gfile', { title: `${p}: ${mark[k] ?? k}`, onclick: () => this.pick({ file: p, zone }) }, h('b', { class: 'st ' + cls }, k), h('span', p)));
    const work = [...st.conflicts.map((c) => file(c.p, '!', 'work', 'C')), ...st.unstaged.map((c) => file(c.p, c.k, 'work', 'M')), ...st.untracked.map((p) => file(p, '?', 'new', 'U'))], cap = (l) => (l.length > 8 ? [...l.slice(0, 8), h('li.small.muted', `and ${l.length - 8} more`)] : l);
    return h('div.zones', h('div.zone', h('h4', 'Working folder'), work.length ? h('ul', cap(work)) : h('p', 'No changes waiting')), h('div.zone.staged', h('h4', 'Staging area'), st.staged.length ? h('ul', cap(st.staged.map((c) => file(c.p, c.k, 'staged', 'A')))) : h('p', 'Empty. git add puts changes here')));
  }
  #graph(repo) {
    const refs = repo.s.refs, tips = [...new Set([repo.head, ...Object.values(refs)].filter(Boolean))];
    if (!tips.length) return h('p.empty', 'No commits yet. The first git commit starts the line.');
    const { list, pos, width } = layout(repo, tips), tx = X0 + width * DX + 4, H = list.length * ROW + 6, W = Math.max(270, this.el.clientWidth || 330);
    const at = (hash) => { const p = pos.get(hash); return [X0 + p.lane * DX, 23 + p.row * ROW]; }, col = (l) => LANES[l % LANES.length], edges = [], nodes = [];
    for (const hash of list) {
      const c = repo.commit(hash), [x, y] = at(hash), lane = pos.get(hash).lane;
      for (const p of c.parents) { if (!pos.has(p)) { edges.push(h('path', { d: `M${x} ${y}V${H}`, stroke: col(lane), 'stroke-width': 3, fill: 'none', 'stroke-dasharray': '3 5' })); continue; } const [px, py] = at(p), pl = pos.get(p).lane; edges.push(h('path', { d: px === x ? `M${x} ${y}V${py}` : px > x ? `M${x} ${y}C${x} ${y + 26} ${px} ${y + 14} ${px} ${y + 40}V${py}` : `M${x} ${y}V${py - 40}C${x} ${py - 14} ${px} ${py - 26} ${px} ${py}`, stroke: col(Math.max(lane, pl)), 'stroke-width': 3, fill: 'none' })); }
      const names = [...(repo.head === hash ? [[repo.branch ? 'HEAD → ' + repo.branch : 'HEAD', 'head']] : []), ...Object.keys(refs).filter((r) => refs[r] === hash && r !== repo.s.head.ref).map((r) => (r.startsWith('refs/tags/') ? [r.slice(10), 'tag'] : r.startsWith('refs/remotes/') ? [r.slice(13), 'remote'] : [r.slice(11), 'local']))];
      let bx = tx; const pills = names.slice(0, 4).map(([t, k]) => { const w = t.length * 7.9 + 16, g = h('g', h('rect', { x: bx, y: y + 2, width: w, height: 19, rx: 9.5, fill: { head: 'var(--plum)', local: 'var(--lilac)', remote: 'var(--sky)', tag: 'var(--sun-soft)' }[k] }), h('text', { class: 'ref', x: bx + 8, y: y + 16, style: `fill:${k === 'head' ? 'var(--on-plum)' : k === 'remote' ? 'var(--sky-ink)' : 'var(--ink)'}` }, t)); bx += w + 5; return g; });
      const msg = c.msg.split('\n')[0], room = Math.floor((W - tx - 62) / 7.2);
      const fresh = !this.seen.has(hash); this.seen.add(hash);
      nodes.push(h('g', { class: `node${fresh ? ' fresh' : ''}${this.sel?.commit === hash ? ' on' : ''}`, tabindex: '0', role: 'button', 'aria-label': `Commit ${repo.short(hash)}: ${msg}`, onclick: () => this.pick({ commit: hash }), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.pick({ commit: hash }); } } }, h('rect', { x: 0, y: y - 18, width: W, height: ROW - 3, fill: 'transparent' }), h('circle', { class: 'halo', cx: x, cy: y, r: 9.5, fill: 'var(--surface)' }), h('circle', { cx: x, cy: y, r: c.parents.length > 1 ? 5 : 7, fill: c.parents.length > 1 ? 'var(--surface)' : col(lane), stroke: col(lane), 'stroke-width': 3 }), h('text', { x: tx, y: y - (names.length ? 5 : -5) }, msg.length > room ? msg.slice(0, room - 1) + '…' : msg), h('text', { class: 'hash', x: W - 56, y: y - (names.length ? 5 : -5) }, repo.short(hash)), pills));
    }
    return h('svg', { class: 'graph', viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': 'Commit graph, newest first' }, edges, nodes);
  }
  #remote(repo) {
    const url = repo.s.config['remote.origin.url']; if (!url) return h('p.small.muted', 'No remote is connected.');
    const key = keyFromUrl(url), server = key && hubRepo(this.world, key), rows = server?.branches().map((b) => { const real = server.s.refs['refs/heads/' + b], known = repo.s.refs['refs/remotes/origin/' + b]; return h('li', h('code', b), ' at ', h('code', repo.short(real)), real !== known ? h('span.small', known ? `. Your origin/${b} still says ${repo.short(known)}. git fetch updates it.` : `. You have not fetched it yet.`) : ''); });
    return h('div', h('h4', 'On the server'), h('p.small.muted', url), server ? rows.length ? h('ul', rows) : h('p.small', 'The repository is empty. git push fills it.') : h('p.small', 'No repository exists at this address.'));
  }
  pick(sel) { this.sel = sel; this.update(); this.el.querySelector('.detail')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  #detail(repo) {
    const s = this.sel; if (!s) return h('p.small.muted', 'Select a commit or a file to look inside.');
    const read = (f) => repo.s.objects[f.h]?.d ?? '';
    if (s.commit) {
      const c = repo.commit(s.commit); if (!c) return null; const list = changesOf(repo, s.commit);
      return h('div.detail', h('h4', c.msg.split('\n')[0]), h('dl.kv', h('dt', 'Commit'), h('dd', h('code', s.commit.slice(0, 12))), h('dt', 'Author'), h('dd', c.name), h('dt', 'Date'), h('dd', gitDate(c)), h('dt', c.parents.length > 1 ? 'Parents' : 'Parent'), h('dd', c.parents.length ? c.parents.map((p) => [h('button.chip', { onclick: () => this.pick({ commit: p }), style: { color: 'inherit', borderColor: 'var(--line)' } }, repo.short(p)), ' ']) : 'none, this is the first commit')), h('pre.shot', { tabindex: '0' }, ansi(stat(list, read, color) + '\n' + (list.length <= 6 ? patch(list, read, color) : ''))));
    }
    const node = this.world.fs.node(join(repo.root, s.file)), idx = repo.s.index[s.file], head = repo.headTree[s.file];
    if (s.zone === 'new' || (!idx && !head)) return h('div.detail', h('h4', s.file), h('p', 'Git does not track this yet. git add would put it in the next commit.'), node?.t === 'f' && h('pre.shot', { tabindex: '0' }, node.data.slice(0, 1500)));
    const [a, b] = s.zone === 'staged' ? [head && read(head), idx && read(idx)] : [idx ? read(idx) : read(head), node?.data], text = patch([{ p: s.file, k: a === undefined ? 'A' : b === undefined ? 'D' : 'M', from: a === undefined ? undefined : { h: 'a', m: '100644' }, to: b === undefined ? undefined : { h: 'b', m: '100644' } }], (f) => (f.h === 'a' ? a : b), color).split('\n').filter((l) => !/index [ab]/.test(l)).join('\n');
    return h('div.detail', h('h4', s.file), h('p', s.zone === 'staged' ? 'Staged: this is what the next commit records.' : 'Changed in your folder, not staged.'), h('pre.shot', { tabindex: '0' }, a === b ? 'No difference any more.' : ansi(text)));
  }
}
