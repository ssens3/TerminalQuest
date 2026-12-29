// Plays one scenario on screen: briefing, live goals, hints, clues, retry, root cause and the closing explanation.
import { h, fill, icon, rich } from '../components/dom.js';
import { workspace } from '../components/workspace.js';
import { Scenario } from './engine.js';
import { celebrate } from '../progress/tracker.js';
import { dailyChallenge } from '../progress/recommend.js';
import { byName } from '../data/commands.js';
import { slug } from '../terminal/terminal-view.js';

const PANEL = { 'git-basics': 'git', staging: 'git', commits: 'git', branches: 'git', conflicts: 'git', stash: 'git', push: 'git', pull: 'git', undo: 'git', history: 'git', remotes: 'remote', 'npm-install': 'packages', 'npm-scripts': 'packages', 'npm-basics': 'packages', ports: 'preview' };

/** opts: def, box (progress bucket), id (progress id), progress, next { href, label }, compact */
export function player({ def, box, id = def.id, progress, next, compact, onDone }) {
  const host = h('div.stack'); let ws = null, sc = null, cleanup = () => {};
  const start = async () => {
    cleanup(); fill(host, h('p.muted', 'Preparing the simulated computer…')); sc = await Scenario.start(def);
    const goals = h('ul.goals'), clues = h('div.stack'), hints = h('div.stack'), end = h('div.stack', { 'aria-live': 'polite' }), hintBtn = h('button.btn.tiny', { onclick: () => { sc.hint(); drawHints(); } }, icon('bulb'), 'Hint');
    const drawGoals = () => fill(goals, def.goals.map((g, i) => h('li', { class: sc.done.has(i) ? 'done' : '' }, h('span.tick', icon('check')), h('span', rich(g.text), sc.done.has(i) && h('span.sr', ' (done)')))));
    const drawHints = () => { fill(hints, def.hints.slice(0, sc.hints).map((t) => h('p.hint', rich(t)))); hintBtn.hidden = sc.hints >= def.hints.length; hintBtn.title = 'Each hint lowers the reward by 10 percent, at most by half'; };
    const drawClues = () => def.clues && fill(clues, h('h3', `Evidence (${sc.clues.size} of ${def.clues.length})`), sc.clues.size ? def.clues.filter((c) => sc.clues.has(c.id)).map((c) => h('p.clue', rich(c.text))) : h('p.small.muted', 'Look around before you change anything. What you find out is noted here.'));
    const brief = [def.symptom && h('p', h('strong', 'Report: '), rich(def.symptom)), def.story && h('p', rich(def.story)), def.objective && h('p', h('strong', 'Your task: '), rich(def.objective)), goals, def.clues && clues, hints, h('div.row', hintBtn, h('button.btn.tiny', { onclick: start }, icon('reset'), 'Start over')), def.cmds?.length ? h('p.small.muted', 'Useful here: ', def.cmds.map((c, i) => [i ? ', ' : '', byName(c) ? h('a', { href: '#cmd-' + slug(c) }, h('code', c)) : h('code', c)])) : null];
    ws = workspace({ world: sc.world, scenario: sc, progress, panel: PANEL[def.skills?.[0]] ?? 'files', brief, short: compact }); drawGoals(); drawHints(); drawClues();
    const finish = () => {
      const r = sc.result(), { gain } = progress.complete(box, id, r.xp, { hints: r.hints, mistakes: r.mistakes }); progress.skill(def.skills, true); if (r.hints === 0) progress.skill(def.skills, true);
      const day = dailyChallenge(); let bonus = 0; if (day.id === id && !progress.data.daily[day.key]) bonus = progress.complete('daily', day.key, day.bonus).gain;
      progress.save('done'); celebrate(progress); onDone?.();
      fill(end, h('div.done-card', { tabindex: '-1' }, h('div.row.between', h('h3', def.clues ? 'Case closed' : compact ? 'Practice complete' : 'Mission complete'), h('span.tag.sun', gain + bonus ? `+${gain + bonus} XP` : 'Already rewarded')), bonus ? h('p', `Includes ${bonus} XP for the daily challenge.`) : null, r.hints ? h('p.small', `Hints used: ${r.hints}. The full reward is ${r.base} XP. Play again without hints to earn the rest.`) : null,
        typeof def.explain === 'string' ? h('p', rich(def.explain)) : def.explain ? h('dl.kv', [['Cause', 'cause'], ['How you found it', 'found'], ['Why the repair works', 'why'], ['Next time', 'avoid']].map(([t, k]) => [h('dt', t), h('dd', rich(def.explain[k]))])) : null,
        h('div.row', next && h('a.btn.main', { href: next.href }, next.label, icon('arrow')), h('button.btn', { onclick: start }, 'Play again')))); end.firstChild.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    const askCause = () => {
      const c = def.cause, note = h('p', { role: 'status' }), box2 = h('fieldset.opts', h('legend', h('h3', c.q)), c.options.map((o, i) => h('button.opt', { onclick: (e) => { if (sc.finished) return; if (sc.answerCause(i)) e.currentTarget.classList.add('good'); else { e.currentTarget.classList.add('bad'); fill(note, 'That does not fit the evidence. Look at the clues and try again.'); } } }, h('span', String.fromCharCode(65 + i)), h('span', o))));
      fill(end, h('div.card.stack', h('p', h('strong', 'It works again. '), sc.clues.size < def.clues.length ? 'You found the repair quickly. Before you close the case, name the cause.' : 'Now name the cause to close the case.'), box2, note)); end.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    sc.events.on('progress', () => { drawGoals(); drawClues(); }); sc.events.on('complete', finish); let asked = false; sc.events.on('fixed', () => { if (!asked) { asked = true; askCause(); } });
    cleanup = () => ws.destroy(); fill(host, ws.el, end); if (!compact) ws.term.focus();
  };
  start();
  return { el: host, destroy: () => cleanup() };
}
