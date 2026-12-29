import { h, icon, rich } from '../components/dom.js';
import { MISSIONS, CHALLENGES } from '../data/missions.js';
import { missionOpen } from '../progress/recommend.js';
import { player } from './player.js';

const head = (title, text) => h('header.head', h('h1', title), h('p', text));
export function missionsView({ progress }) {
  const p = progress.data, done = Object.keys(p.missions).length;
  return { el: h('div.stack', head('Missions', 'Build a website for the Garden Club, one step at a time. Each mission opens the next. Any way that reaches the goal counts.'), h('div.row', h('div.bar.grow', { style: { maxWidth: '420px' } }, h('i', { style: { width: (done / MISSIONS.length) * 100 + '%' } })), h('span.small', `${done} of ${MISSIONS.length} finished`)),
    h('ol.trail', MISSIONS.map((m, i) => { const ok = p.missions[m.id], open = missionOpen(p, m), kids = [h('span.num', ok ? icon('check') : open ? String(i + 1) : icon('lock', 'Locked')), h('h3', m.title), h('p', open ? rich(m.objective) : `Opens after "${MISSIONS[i - 1].title}".`), h('div.row', h('span.tag.sun', `${m.xp} XP`), ok && h('span.small.muted', `earned ${ok.xp}`))]; return h('li', open ? h('a.card.stop', { class: ok ? 'ok' : '', href: '#mission-' + m.id }, kids) : h('div.card.stop.locked', kids)); }))) };
}
export function missionView({ progress, id }) {
  const i = MISSIONS.findIndex((m) => m.id === id), m = MISSIONS[i]; if (!m) return null;
  if (!missionOpen(progress.data, m)) return { el: h('div.stack', head(m.title, 'This mission is still locked.'), h('a.btn', { href: '#missions' }, icon('back'), 'All missions')) };
  const nx = MISSIONS[i + 1], pl = player({ def: m, box: 'missions', progress, next: nx ? { href: '#mission-' + nx.id, label: 'Next mission' } : { href: '#challenges', label: 'On to the project challenges' } });
  return { wide: true, el: h('div.stack', h('header.head', h('p.crumb', h('a', { href: '#missions' }, 'Missions'), ` / ${i + 1} of ${MISSIONS.length}`), h('h1', m.title)), pl.el), destroy: pl.destroy };
}
export function challengesView({ progress }) {
  const p = progress.data;
  return { el: h('div.stack', head('Project challenges', 'Whole projects from start to finish. They combine several courses, and nobody tells you the order.'), h('ul.trail', CHALLENGES.map((c) => h('li', h('a.card.stop', { class: p.challenges[c.id] ? 'ok' : '', href: '#challenge-' + c.id }, h('span.num', p.challenges[c.id] ? icon('check') : c.letter), h('h3', c.title), h('p', rich(c.objective)), h('div.row', h('span.tag.sun', `${c.xp} XP`))))))) };
}
export function challengeView({ progress, id }) {
  const i = CHALLENGES.findIndex((m) => m.id === id), c = CHALLENGES[i]; if (!c) return null;
  const nx = CHALLENGES[i + 1], pl = player({ def: c, box: 'challenges', progress, next: nx ? { href: '#challenge-' + nx.id, label: 'Next challenge' } : { href: '#play', label: 'Free play' } });
  return { wide: true, el: h('div.stack', h('header.head', h('p.crumb', h('a', { href: '#challenges' }, 'Project challenges'), ` / ${c.letter}`), h('h1', c.title)), pl.el), destroy: pl.destroy };
}
