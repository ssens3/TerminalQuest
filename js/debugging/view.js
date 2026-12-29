import { h, icon } from '../components/dom.js';
import { CASES } from '../data/debug-cases.js';
import { player } from '../missions/player.js';
const LEVELS = [['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']];
export function casesView({ progress }) {
  const p = progress.data;
  return { el: h('div.stack', h('header.head', h('h1', 'Debugging'), h('p', 'Broken projects with real symptoms. Collect evidence, repair the fault, then name the cause.')), LEVELS.map(([id, title]) => h('section.stack', h('h2', title), h('ul.trail', CASES.filter((c) => c.level === id).map((c) => h('li', h('a.card.stop', { class: p.cases[c.id] ? 'ok' : '', href: '#case-' + c.id }, h('span.num', icon(p.cases[c.id] ? 'check' : 'search')), h('h3', c.title), h('p', c.symptom), h('div.row', h('span.tag.sun', `${c.xp} XP`))))))))) };
}
export function caseView({ progress, id }) {
  const i = CASES.findIndex((c) => c.id === id), c = CASES[i]; if (!c) return null;
  const nx = CASES.slice(i + 1).concat(CASES.slice(0, i)).find((x) => !progress.data.cases[x.id]), pl = player({ def: c, box: 'cases', progress, next: nx ? { href: '#case-' + nx.id, label: 'Next case' } : { href: '#debugging', label: 'All cases' } });
  return { wide: true, el: h('div.stack', h('header.head', h('p.crumb', h('a', { href: '#debugging' }, 'Debugging'), ` / ${c.level}`), h('h1', c.title)), pl.el), destroy: pl.destroy };
}
