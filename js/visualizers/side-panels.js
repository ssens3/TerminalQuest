// Files, packages, the simulated GitHub and the preview browser.
import { h, fill, icon, toast } from '../components/dom.js';
import { openEditor } from '../components/editor.js';
import { Repo } from '../git/repo.js';
import { installed, findRoot } from '../npm/npm.js';
import { satisfies } from '../npm/semver.js';
import { createHubRepo, openPull, mergePull, hubRepo, urlFor } from '../git/hub.js';
import { request } from '../terminal/commands/network.js';
import { join, basename } from '../filesystem/paths.js';
import { plural } from '../core/util.js';

export class FilesView {
  constructor(world, where) { Object.assign(this, { world, where, open: new Set() }); this.el = h('div.stack'); }
  update() {
    const { world } = this, cwd = this.where(), home = world.local.home, repo = Repo.find(world, cwd);
    const root = repo ? repo.root : cwd === home || !cwd.startsWith(home + '/') ? cwd : home + '/' + cwd.slice(home.length + 1).split('/').slice(0, cwd.includes('/projects/') ? 2 : 1).join('/');
    const mark = {}; if (repo) { const st = repo.status(); for (const f of st.unstaged) mark[f.p] = 'M'; for (const f of st.staged) mark[f.p] ??= 'A'; for (const p of st.untrackedFiles) mark[p] = 'U'; for (const c of st.conflicts) mark[c.p] = 'C'; }
    const build = (path) => {
      const node = world.fs.node(path); if (node?.t !== 'd') return null;
      return h('ul', Object.keys(node.kids).sort((a, b) => (node.kids[a].t === node.kids[b].t ? (a < b ? -1 : 1) : node.kids[a].t === 'd' ? -1 : 1)).map((name) => {
        const p = join(path, name), n = node.kids[name], dir = n.t === 'd', heavy = ['node_modules', '.git', 'dist'].includes(name), isOpen = dir && (this.open.has(p) || (!heavy && !this.open.has('-' + p) && (cwd === p || cwd.startsWith(p + '/') || p.split('/').length - root.split('/').length < 2))), rel = repo ? repo.rel(p) : '';
        return h('li', { class: cwd === p ? 'here' : '' }, h('button', { class: heavy || name.startsWith('.') ? 'faint' : '', 'aria-expanded': dir ? String(isOpen) : undefined, title: dir ? 'Open or close this folder' : 'View or edit', onclick: () => (dir ? this.flip(p, isOpen) : this.edit(p)) }, icon(dir ? 'folder' : 'file'), name, mark[rel] && h('b', { class: 'st ' + mark[rel], title: { M: 'changed', A: 'staged', U: 'new', C: 'conflict' }[mark[rel]] }, mark[rel])), isOpen && build(p));
      }));
    };
    const tree = build(root); tree?.classList.add('ftree');
    fill(this.el, h('p.small.muted', root.replace(home, '~')), tree?.childNodes.length ? tree : h('p.empty', 'This folder is empty.'), h('p.small.muted', 'Select a file to view or edit it. The highlighted folder is where the shell is.'));
  }
  flip(p, isOpen) { this.open.delete(p); this.open.delete('-' + p); this.open.add(isOpen ? '-' + p : p); this.update(); }
  async edit(p) {
    const fs = this.world.fs; if (!fs.exists(p)) return; const before = fs.read(p); fs.emit('read', { path: p });
    if (fs.node(p).own !== this.world.local.user) { toast('This file belongs to the system. You can read it, but not save it.', 'lock'); }
    const after = await openEditor(p.replace(this.world.local.home, '~'), before); if (after === null || after === before || fs.node(p)?.own !== this.world.local.user) return;
    fs.write(p, after); this.world.emit('edited', { path: p }); toast(`Saved ${basename(p)}`, 'check');
  }
}
export class PackageView {
  constructor(world, where, insert) { Object.assign(this, { world, where, insert }); this.el = h('div.stack'); }
  update() {
    const { world } = this, fs = world.fs, root = findRoot(fs, this.where()), file = join(root, 'package.json'), procs = world.local.procs.filter((p) => p.port), running = h('div', h('h4', 'Running servers'), procs.length ? h('ul', procs.map((p) => h('li', h('code', `localhost:${p.port}`), ` process ${p.pid}, started in ${(p.cwd ?? '').replace(world.local.home, '~')}`))) : h('p.empty', 'None.'));
    if (!fs.isFile(file)) { fill(this.el, h('p.empty', 'There is no package.json in this folder. ', h('code', 'npm init -y'), ' creates one.'), running); return; }
    let p; try { p = JSON.parse(fs.read(file)); } catch (e) { fill(this.el, h('p.empty', h('strong', 'package.json is not valid JSON. '), e.message), running); return; }
    const have = installed(fs, root), rows = (o, dev) => Object.entries(o ?? {}).map(([n, r]) => { const v = have['node_modules/' + n]; return h('tr', h('td', h('code', n), dev && h('span.small.muted', ' dev')), h('td', h('code', r)), h('td', v ? h('span', { class: 'tag ' + (satisfies(v, r) ? 'green' : 'rose') }, v) : h('span.tag.rose', 'missing'))); });
    const list = [...rows(p.dependencies), ...rows(p.devDependencies, true)], total = Object.keys(have).length;
    fill(this.el, h('div', h('h3', p.name ?? basename(root)), h('p.small.muted', `version ${p.version ?? 'not set'}`)), h('div', h('h4', 'Scripts'), Object.keys(p.scripts ?? {}).length ? h('div.row', Object.entries(p.scripts).map(([n, s]) => h('button.btn.tiny', { title: s, onclick: () => this.insert(['start', 'test'].includes(n) ? `npm ${n}` : `npm run ${n}`) }, n))) : h('p.empty', 'No scripts yet.')),
      h('div.scroll', h('h4', 'Packages'), list.length ? h('table', h('tr', h('th', 'Name'), h('th', 'Wanted'), h('th', 'Installed')), list) : h('p.empty', 'No dependencies.')), h('dl.kv', h('dt', 'node_modules'), h('dd', total ? `${total} packages` : 'not there. Run npm install'), h('dt', 'package-lock.json'), h('dd', fs.isFile(join(root, 'package-lock.json')) ? 'present' : 'not there')), running);
  }
}
export class RemoteView {
  constructor(world) { this.world = world; this.el = h('div.stack'); }
  update() {
    const { world } = this, hub = world.hub, name = h('input', { type: 'text', id: 'hub-name', placeholder: 'garden-club', 'aria-label': 'Repository name' });
    const make = (e) => { e.preventDefault(); const n = name.value.trim().replace(/\s+/g, '-'); if (!/^[\w.-]+$/.test(n)) { toast('Use letters, digits, dots and dashes.', 'x'); return; } const key = `${hub.user}/${n}`; if (hub.repos[key]) { toast('You already have a repository with that name.', 'x'); return; } createHubRepo(world, key); this.update(); };
    fill(this.el, h('p.small.muted', 'A simulated GitHub. Everything here stays in your browser. You are ', h('code', hub.user), '.'), h('form.row', { onsubmit: make }, h('div.grow', name), h('button.btn.tiny', { type: 'submit' }, icon('plus'), 'New repository')),
      Object.keys(hub.repos).length ? Object.keys(hub.repos).map((k) => this.#card(k)) : h('p.empty', 'No repositories yet.'));
  }
  #card(key) {
    const { world } = this, r = hubRepo(world, key), info = world.hub.repos[key], main = r.branches().includes('main') ? 'main' : r.branches()[0], tip = main && r.commit(r.s.refs['refs/heads/' + main]), url = urlFor(key), mine = info.owner === world.hub.user || info.collaborators.includes(world.hub.user);
    const copy = h('button.btn.tiny', { onclick: async () => { try { await navigator.clipboard.writeText(url); toast('Address copied', 'copy'); } catch { toast(url, 'copy'); } } }, icon('copy'), 'Copy address');
    const waiting = mine ? r.branches().filter((b) => b !== main && !r.isAncestor(r.s.refs['refs/heads/' + b], r.s.refs['refs/heads/' + main]) && !info.pulls.some((p) => p.from === b && p.state === 'open')) : [];
    return h('div.remote-card', h('div.row.between', h('h3', key), h('span.tag', info.visibility)), h('code', url), h('div.row', copy, mine ? null : h('span.small.muted', 'You can read it, but not push to it.')),
      tip ? h('p.small', `${main}: "${tip.msg.split('\n')[0]}" by ${tip.name}. ${plural(r.history([r.s.refs['refs/heads/' + main]]).length, 'commit')}, ${plural(r.branches().length, 'branch', 'branches')}.`) : h('p.small', 'Empty. Connect a local repository with ', h('code', 'git remote add origin'), ' and push.'),
      waiting.map((b) => h('div.row', h('code', b), h('span.small', 'has commits that are not in ' + main), h('button.btn.tiny', { onclick: () => { openPull(world, key, { from: b, to: main, title: r.commit(r.s.refs['refs/heads/' + b]).msg.split('\n')[0] }); this.update(); } }, 'Open pull request'))),
      info.pulls.map((p) => h('div.row', h('span', { class: 'tag ' + (p.state === 'open' ? 'green' : '') }, `#${p.n} ${p.state}`), h('span.small', `${p.title} (${p.from} into ${p.to})`), p.state === 'open' && h('button.btn.tiny', { onclick: () => { const bad = mergePull(world, key, p.n); if (bad.length) toast(`Conflict in ${bad.join(', ')}. Merge ${p.to} into your branch locally, solve it, and push.`, 'x'); this.update(); } }, 'Merge'))));
  }
}
export class PreviewView {
  constructor(world) { this.world = world; this.el = h('div.stack'); this.path = '/'; }
  update() {
    const list = this.world.local.procs.filter((p) => p.port); if (!list.some((p) => p.port === this.port)) this.port = list.at(-1)?.port;
    if (!this.port) { fill(this.el, h('p.empty', 'No server is running. Start one, for example with ', h('code', 'npm run dev'), ', and the page appears here.')); return; }
    const r = request(this.world, `http://localhost:${this.port}${this.path}`), html = r.type === 'text/html';
    const css = (t) => t.replace(/<link[^>]+href="([^"]+\.css)"[^>]*>/g, (_, p) => { const c = request(this.world, `http://localhost:${this.port}${p}`); return c.status === 200 ? `<style>${c.body.replace(/<\//g, '')}</style>` : ''; }).replace(/<script[\s\S]*?<\/script>/g, '');
    const path = h('input', { type: 'text', id: 'preview-path', value: this.path, 'aria-label': 'Path', style: { minHeight: '34px', padding: '3px 8px' }, onchange: () => { this.path = path.value.startsWith('/') ? path.value : '/' + path.value; this.update(); } });
    fill(this.el, h('div.row', list.map((p) => h('button.btn.tiny', { onclick: () => { this.port = p.port; this.update(); } }, `localhost:${p.port}`)), h('button.btn.tiny', { onclick: () => { this.world.emit('inspect', { what: 'preview' }); this.world.emit('edited', {}); this.update(); } }, icon('reset'), 'Load page')),
      h('div.browser', h('div.addr', h('span', { class: 'tag ' + (r.status === 200 ? 'green' : 'rose') }, String(r.status)), h('span', `localhost:${this.port}`), path), html ? h('iframe', { sandbox: '', title: 'Page from the simulated server', srcdoc: css(r.body) }) : h('pre.shot', r.body)), h('p.small.muted', 'The preview shows HTML and CSS. JavaScript in your files is not run.'));
  }
}
