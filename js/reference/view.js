import { h, fill, icon, rich, shot } from '../components/dom.js';
import { COMMANDS, CATEGORIES, COMPARE, EQUIVALENTS, byName } from '../data/commands.js';
import { LESSONS } from '../data/lessons/index.js';
import { slug } from '../terminal/terminal-view.js';
import { demo } from './demo.js';
const NAMES = { bash: 'Bash (Linux, macOS)', ps: 'PowerShell', cmd: 'CMD' };
let query = '', filter = 'all';
export function referenceView({ progress, id, compare }) {
  const c = id && COMMANDS.find((x) => slug(x.n) === id), cmp = compare && COMPARE.find((x) => x.id === compare), list = h('nav.stack', { 'aria-label': 'Commands' });
  if ((id && !c) || (compare && !cmp)) return null; if (c && progress.data.recent[0] !== c.n) progress.viewed(c.n);
  const search = h('input', { type: 'search', id: 'ref-search', placeholder: 'Search commands', value: query, 'aria-label': 'Search commands', oninput: () => { query = search.value; draw(); } }), pick = h('select', { id: 'ref-filter', 'aria-label': 'Filter', onchange: () => { filter = pick.value; draw(); } }, [['all', 'All commands'], ['bash', 'Works in Bash'], ['ps', 'Works in PowerShell'], ['cmd', 'Works in CMD'], ['saved', 'Bookmarked'], ['todo', 'Not yet understood']].map(([v, t]) => h('option', { value: v, selected: v === filter }, t)));
  const draw = () => {
    const q = query.trim().toLowerCase(), hit = (x) => (!q || [x.n, x.d, x.use, ...x.f.map((f) => f.join(' '))].join(' ').toLowerCase().includes(q)) && (filter === 'all' || (filter === 'saved' ? progress.has('bookmarks', x.n) : filter === 'todo' ? !progress.has('understood', x.n) : x.sh.includes(filter)));
    const rows = Object.entries(CATEGORIES).map(([k, t]) => { const l = COMMANDS.filter((x) => x.cat === k && hit(x)); return l.length && h('div', h('h2', t), h('ul', l.map((x) => h('li', h('a', { href: '#cmd-' + slug(x.n), 'aria-current': x === c ? 'page' : null }, x.n, progress.has('understood', x.n) ? icon('check', 'Understood') : progress.has('bookmarks', x.n) ? icon('star', 'Bookmarked') : null))))); }).filter(Boolean);
    fill(list, rows.length ? rows : h('p.muted', 'Nothing matches.'));
  };
  draw();
  const page = c ? commandPage(c, progress, draw) : cmp ? comparePage(cmp) : overview(progress);
  const el = h('div.ref', { class: c || cmp ? 'picked' : '' }, h('aside.ref-list', h('div.stack', { style: { gap: '8px' } }, search, pick), list), page);
  requestAnimationFrame(() => { const cur = list.querySelector('[aria-current]'); if (cur) list.parentElement.scrollTop = cur.offsetTop - 160; }); return { el };
}
function commandPage(c, progress, redraw) {
  const out = h('div', h('pre.shot', '…')); if (c.demo.length) demo(c.demo, { profile: c.shell ?? 'bash' }).then((r) => fill(out, shot(r)));
  const btn = (kind, on, off, ic) => { const b = h('button.btn.tiny'); const d = () => { const has = progress.has(kind, c.n); fill(b, icon(ic), has ? on : off); b.setAttribute('aria-pressed', String(has)); b.classList.toggle('main', has); }; b.addEventListener('click', () => { progress.toggle(kind, c.n); d(); redraw(); }); d(); return b; };
  const lessons = LESSONS.filter((l) => l.cmds.includes(c.n)), cmps = COMPARE.filter((x) => x.a === c.n || x.b === c.n);
  return h('article.ref-page', h('header.head', h('h1', c.n), h('p', { style: { color: 'var(--ink)', fontSize: '20px' } }, c.d), h('div.row', btn('bookmarks', 'Bookmarked', 'Bookmark', 'star'), btn('understood', 'Understood', 'Mark as understood', 'check')), h('div.row', Object.entries(NAMES).map(([k, t]) => h('span', { class: 'tag ' + (c.sh.includes(k) ? 'green' : ''), style: c.sh.includes(k) ? {} : { opacity: 0.6 } }, c.sh.includes(k) ? t : `not in ${t}`)))),
    c.danger && h('p.hint', h('strong', 'Can destroy work. '), 'Check what it will affect before you press Enter. The simulator asks first, a real shell usually does not.'), h('section', h('h2', 'Why it exists'), h('p', rich(c.why))), h('section', h('h2', 'Syntax'), h('pre.shot', c.syn)),
    c.f.length ? h('section', h('h2', 'Options and arguments'), h('div.scroll', h('table', c.f.map(([a, b]) => h('tr', h('td', h('code', a)), h('td', rich(b))))))) : null, h('section', h('h2', 'Examples'), h('div.scroll', h('table', c.ex.map(([a, b]) => h('tr', h('td', h('code', a)), h('td', b)))))), c.demo.length ? h('section', h('h2', 'What it prints'), out, h('p.small.muted', 'Run just now in a sample project.')) : null,
    c.err.length ? h('section', h('h2', 'When it goes wrong'), h('ul.mistakes', c.err.map(([a, b]) => h('li', h('b', a), rich(b))))) : null, h('section', h('h2', 'When developers use it'), h('p', rich(c.use))),
    h('section', h('h2', 'Related'), h('div.row', c.rel.map((r) => (byName(r) ? h('a.btn.tiny', { href: '#cmd-' + slug(byName(r).n) }, h('code', r)) : h('code', r))), cmps.map((x) => h('a.btn.tiny', { href: '#compare-' + x.id }, `${x.a} or ${x.b}?`)), lessons.map((l) => h('a.btn.tiny', { href: '#lesson-' + l.id }, l.title)))));
}
const comparePage = (x) => h('article.ref-page', h('header.head', h('p.crumb', h('a', { href: '#reference' }, 'Reference')), h('h1', { style: { fontFamily: 'var(--sans)' } }, `${x.a} or ${x.b}?`)), h('div.card', h('div.vs', h('div.h', ''), h('div.h', x.a), h('div.h', x.b), x.rows.map(([k, a, b]) => [h('div.k', k), h('div', a), h('div', b)]))), h('p.hint', rich(x.tip)), h('div.row', [x.a, x.b].map((n) => byName(n) && h('a.btn.tiny', { href: '#cmd-' + slug(n) }, h('code', n)))));
const overview = (progress) => h('article.ref-page', h('header.head', h('h1', { style: { fontFamily: 'var(--sans)' } }, 'Command reference'), h('p', `${COMMANDS.length} commands. What each one prints comes from the simulator, not from a script. Choose one from the list.`)),
  progress.data.recent.length ? h('section', h('h2', 'Recently viewed'), h('div.row', progress.data.recent.map((n) => h('a.btn.tiny', { href: '#cmd-' + slug(n) }, h('code', n))))) : null, h('section', h('h2', 'Often confused'), h('div.grid', COMPARE.map((x) => h('a.card', { href: '#compare-' + x.id, style: { color: 'var(--ink)', textDecoration: 'none', padding: '14px 18px' } }, h('strong', `${x.a} or ${x.b}?`))))),
  h('section', h('h2', 'How this differs from a real computer'), h('ul', ['Output follows real Bash, npm and Git closely, but only for the options listed here.', 'JavaScript files are read, not run. node prints plain text messages and opens the port that the code names.', 'The package registry holds a few dozen packages. Their versions are a snapshot.', 'PowerShell passes text through pipes here. The real one passes objects.', 'One set of files is shown through three shells. A real computer has one operating system.', 'Questions marked "Simulator check" do not exist in a real shell.'].map((t) => h('li', t)))),
  h('section', h('h2', 'The same job in three shells'), h('div.scroll', h('table', h('tr', h('th', 'Job'), h('th', 'Bash'), h('th', 'PowerShell'), h('th', 'CMD')), EQUIVALENTS.map(([w, ...r]) => h('tr', h('td', w), r.map((x) => h('td', h('code', x)))))))));
