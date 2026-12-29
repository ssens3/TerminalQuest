import { h, icon } from '../components/dom.js';
import { COURSES } from '../data/lessons/index.js';
import { ACHIEVEMENTS } from '../progress/achievements.js';
import { recommend, dailyChallenge, continueLesson } from '../progress/recommend.js';
import { plant, windowScene } from '../visualizers/plant.js';
import { slug } from '../terminal/terminal-view.js';
import { byName } from '../data/commands.js';

export const RANKS = ['Seed', 'Sprout', 'Seedling', 'Climber', 'Budding', 'In bloom', 'Gardener', 'Head gardener'];
export const rank = (n) => RANKS[Math.min(RANKS.length - 1, Math.floor((n - 1) / 1.5))];
export function dashboard({ progress }) {
  const p = progress.data, lv = progress.level, streak = progress.streak(), isNew = !p.xp, cont = continueLesson(p), day = dailyChallenge(), dayDone = p.daily[day.key], hour = new Date().getHours();
  const badges = ACHIEVEMENTS.filter((a) => p.achievements[a.id]).sort((a, b) => p.achievements[b.id] - p.achievements[a.id]).slice(0, 3), used = Object.entries(p.commands).sort((a, b) => b[1] - a[1]).filter(([c]) => byName(c)).slice(0, 10);
  const el = h('div.stack', { style: { gap: '22px' } },
    h('section.sill', h('div.hello', h('h1', isNew ? 'Learn the terminal by using one' : `Good ${hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 18 ? 'afternoon' : 'evening'}${p.name ? ', ' + p.name.split(' ')[0] : ''}`),
      isNew ? h('p', { style: { maxWidth: '46ch' } }, 'You get a simulated computer with files, npm, Git and its own GitHub. Nothing you type can harm the real one. Each plant is a course, and it grows as you learn.') : h('div.lvl', h('div.row', h('span', `Level ${lv.n}, ${rank(lv.n)}`), h('span', `${p.xp} XP`)), h('div.bar.sun', { role: 'progressbar', 'aria-valuenow': String(Math.round(lv.part * 100)), 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': 'Progress to the next level' }, h('i', { style: { width: lv.part * 100 + '%' } })), h('span.small', `${lv.to - p.xp} XP to level ${lv.n + 1}`)),
      h('div.row', isNew ? h('a.btn.main', { href: '#mission-first-project' }, 'Start the first mission', icon('arrow')) : cont && h('a.btn.main', { href: '#lesson-' + cont.id }, 'Continue learning', icon('arrow')), isNew ? h('a.btn', { href: '#lesson-terminal-and-shell' }, 'Begin with a lesson') : h('span.tag.rose', icon('flame'), streak ? ` ${streak} ${streak === 1 ? 'day' : 'days'} in a row` : ' Finish something today to start a streak'))),
      windowScene(), h('nav.pots', { 'aria-label': 'Courses' }, COURSES.map((c, i) => { const d = c.lessons.filter((l) => p.lessons[l.id]).length; return h('a.pot', { href: '#course-' + c.id, 'aria-label': `${c.title}: ${d} of ${c.lessons.length} lessons` }, plant(i, d / c.lessons.length), h('span', SHORT[c.id], h('small', `${d}/${c.lessons.length}`))); }))),
    h('div.dash',
      h('section.card.w8', h('h2', 'Recommended next'), h('ul.next', recommend(p).map((r) => h('li', h('a', { href: r.href }, h('b', r.title), h('span.tag', r.kind), h('p', r.why)))))),
      h('section.card.feature', h('div.stack', { style: { gap: '6px' } }, h('p.small', 'Daily challenge'), h('h2', day.title), h('p', `${day.kind}. ${dayDone ? 'Done for today. Come back tomorrow.' : `Worth ${day.bonus} extra XP today.`}`)), h('a.btn', { href: day.href }, dayDone ? 'Play again' : 'Take it on')),
      h('section.card.w6.stack', h('h2', 'Recent achievements'), badges.length ? badges.map((a) => h('div.badge', h('span.medal', icon(a.icon)), h('div', h('h3', a.title), h('p', a.about)))) : h('p.muted', 'Your first one is a single command away.'), h('a', { href: '#achievements' }, 'All achievements')),
      h('section.card.w6.stack', h('h2', 'Commands you use'), used.length ? h('div.row', used.map(([c, n]) => h('a.tag', { href: '#cmd-' + slug(c), title: `${n} times` }, h('span', { style: { fontFamily: 'var(--mono)' } }, c)))) : h('p.muted', 'Commands you try are collected here.'), h('a', { href: '#reference' }, 'Command reference'))));
  return { el };
}
export const SHORT = { terminal: 'Terminal', files: 'Files', techniques: 'Techniques', npm: 'npm', git: 'Git', github: 'GitHub', network: 'Network', workflow: 'Workflow' };
