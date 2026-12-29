import { h, fill, icon, rich, shot } from '../components/dom.js';
import { COURSES, LESSONS, lessonById } from '../data/lessons/index.js';
import { COMPARE } from '../data/commands.js';
import { plant } from '../visualizers/plant.js';
import { player } from '../missions/player.js';
import { demo } from '../reference/demo.js';
import { slug } from '../terminal/terminal-view.js';

const PATHS = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };
const courseCard = (c, i, p) => { const d = c.lessons.filter((l) => p.lessons[l.id]).length; return h('section.card.course', { id: 'c-' + c.id }, h('div.art', plant(i, d / c.lessons.length)), h('div.stack', { style: { gap: '7px', paddingBottom: '8px' } }, h('div.row', h('span.tag', PATHS[c.path]), h('span.small.muted', `${d} of ${c.lessons.length} lessons`)), h('h2', `${c.n}. ${c.title}`), h('p.muted', c.about)), h('ul.lessons', c.lessons.map((l) => h('li', h('a', { href: '#lesson-' + l.id }, p.lessons[l.id] ? icon('check', 'Done') : h('span.o'), l.title, h('small', `${l.mins} min`)))))); };
export function learnView({ progress, id }) {
  const el = h('div.stack', { style: { gap: '20px' } }, h('header.head', h('h1', 'Learn'), h('p', 'Eight courses, from the first command to a complete workflow. Every lesson ends with practice in the simulator.')), COURSES.map((c, i) => courseCard(c, i, progress.data)));
  if (id) requestAnimationFrame(() => el.querySelector('#c-' + id)?.scrollIntoView({ block: 'start' })); return { el, keepScroll: !!id };
}
/** A row of steps that lights up one after another. */
export function flow({ title, steps }) {
  const li = steps.map(([a, b], i) => h('li', { class: i ? '' : 'on' }, h('b', a), b)); let at = 0, timer;
  const to = (n) => { at = (n + li.length) % li.length; li.forEach((x, i) => x.classList.toggle('on', i <= at)); const row = li[0].parentElement; if (row && row.scrollWidth > row.clientWidth) row.scrollTo({ left: li[at].offsetLeft - row.offsetLeft - 40, behavior: 'smooth' }); };
  const play = h('button.btn.tiny', { onclick: () => { clearInterval(timer); to(0); timer = setInterval(() => { if (!play.isConnected || at === li.length - 1) { clearInterval(timer); return; } to(at + 1); }, 950); } }, icon('play'), 'Play');
  return h('figure.flow', h('div.row.between', h('figcaption', h('strong', title)), h('div.row', play, h('button.btn.tiny', { 'aria-label': 'Next step', onclick: () => { clearInterval(timer); to(at + 1); } }, 'Step', icon('arrow')))), h('ol.steps', li));
}
export function lessonView({ progress, id }) {
  const l = lessonById(id); if (!l) return null; progress.data.last = id; progress.save('last');
  const c = COURSES.find((x) => x.id === l.course), n = LESSONS.indexOf(l), nx = LESSONS[n + 1], cmp = COMPARE.find((x) => x.id === l.compare);
  const examples = l.examples.map((e) => { const out = h('div', h('pre.shot', '…')); demo(e.run, { profile: e.sh, all: e.all }).then((rows) => fill(out, shot(rows))); return h('div.ex', out, h('p.small.muted', e.sh === 'ps' ? 'PowerShell. ' : e.sh === 'cmd' ? 'CMD. ' : '', rich(e.note))); });
  const def = { ...l.practice, id: l.id, title: l.title, skills: l.skills, cmds: l.cmds, xp: l.practice.xp ?? 30, story: l.practice.story };
  const pl = player({ def, box: 'lessons', id: l.id, progress, compact: true, next: nx ? { href: '#lesson-' + nx.id, label: 'Next lesson' } : { href: '#missions', label: 'Missions' } });
  const el = h('div.stack', { style: { gap: '30px' } }, h('article.lesson', h('header.head', h('p.crumb', h('a', { href: '#course-' + c.id }, c.title), ` / ${c.lessons.indexOf(l) + 1} of ${c.lessons.length}`), h('h1', l.title)),
    h('p.concept', rich(l.concept)), h('section', h('h2', 'Why it matters'), h('p', rich(l.purpose))), h('section', h('h2', 'How it works'), l.explain.map((t) => h('p', rich(t)))), flow(l.flow), l.viz && h('p', h('a', { href: '#git' }, 'Watch this in the Git visualizer')), h('section', h('h2', 'Syntax'), h('pre.shot', l.syntax)),
    h('section', h('h2', 'Examples and their output'), h('p.small.muted', 'Produced by the simulator just now, in a sample project.'), examples), h('section', h('h2', 'Common mistakes'), h('ul.mistakes', l.mistakes.map(([a, b]) => h('li', h('b', rich(a)), rich(b))))), h('section', h('h2', 'In practice'), h('p', rich(l.practical))), cmp && h('p', h('a', { href: '#compare-' + cmp.id }, `Compare: ${cmp.a} and ${cmp.b}`))),
    h('section.stack', { id: 'practice' }, h('h2', 'Your turn'), h('p.muted', `Solve this in the terminal to finish the lesson and earn ${def.xp} XP.`), pl.el),
    h('section.lesson', h('h2', 'Related'), h('div.row', l.related.map((r) => h('a.btn.tiny', { href: '#lesson-' + r }, lessonById(r).title)), l.cmds.map((x) => h('a.btn.tiny', { href: '#cmd-' + slug(x) }, h('code', x))))));
  return { el, destroy: pl.destroy };
}
