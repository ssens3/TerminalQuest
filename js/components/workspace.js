// Terminal plus inspection panels. Used by missions, cases, challenges, lessons, free play and the Git lab.
import { h, fill } from './dom.js';
import { TerminalView } from '../terminal/terminal-view.js';
import { GitView } from '../visualizers/git-view.js';
import { FilesView, PackageView, RemoteView, PreviewView } from '../visualizers/side-panels.js';
import { track } from '../progress/tracker.js';

export function workspace({ world, cwd, scenario, progress, panel = 'files', brief, suggestions = false, short = false }) {
  const where = () => term?.now?.shell.cwd ?? cwd ?? world.local.home, prefs = (k) => progress.pref(k);
  let term = null; const offTrack = track(world, progress);
  const views = { files: ['Files', new FilesView(world, where)], git: ['Git', new GitView(world, where)], packages: ['Packages', new PackageView(world, where, (c) => term.insert(c))], remote: ['Remote', new RemoteView(world)], preview: ['Preview', new PreviewView(world)] };
  let now = panel; const tabs = h('div.ptabs', { role: 'tablist', 'aria-label': 'Inspect the simulated computer' }), body = h('div.pbody'), news = new Set();
  const draw = () => {
    fill(tabs, Object.entries(views).map(([id, [t]]) => h('button', { role: 'tab', id: 'panel-' + id, 'aria-selected': String(id === now), onclick: () => { now = id; news.delete(id); draw(); } }, t, news.has(id) && h('span.dot', { title: 'Something changed' }))));
    views[now][1].update(); if (body.firstChild !== views[now][1].el) fill(body, views[now][1].el);
  };
  let queued = false; const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; draw(); }); };
  const offs = [['fs', 'files'], ['git', 'git'], ['npm', 'packages'], ['hub', 'remote'], ['proc', 'preview'], ['cd'], ['command'], ['edited']].map(([t, p]) => world.events.on(t, () => { if (p && p !== now) news.add(p); later(); }));
  offs.push(world.events.on('explore', () => { now = 'files'; later(); }));
  term = new TerminalView({ world, cwd: scenario?.cwd ?? cwd, prefs, setPref: (k, v) => progress.pref(k, v), suggestions, onShell: (sh) => scenario?.attach(sh), onClose: (sh) => scenario?.detach(sh) });
  news.clear(); draw();
  const el = h('div', { class: `ws${brief ? '' : ' nobrief'}${short ? ' short' : ''}` }, brief && h('div.card.brief', brief), term.el, h('section.card.panel', { 'aria-label': 'Inspection panels' }, tabs, body));
  return { el, term, show: (id) => { now = id; draw(); }, refresh: draw, destroy() { offTrack(); offs.forEach((f) => f()); for (const s of term.sessions) if (s.shell.onInterrupt) s.shell.interrupt(); } };
}
