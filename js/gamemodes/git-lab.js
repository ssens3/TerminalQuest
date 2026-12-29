import { h, fill, icon, rich } from '../components/dom.js';
import { workspace } from '../components/workspace.js';
import { DEMOS } from '../data/git-demos.js';
import { Scenario } from '../missions/engine.js';
export function gitLabView({ progress, id }) {
  const demo = DEMOS.find((d) => d.id === id) ?? DEMOS[0], host = h('div.stack', h('p.muted', 'Preparing the repository…')); let ws, dead = false;
  const start = async () => {
    ws?.destroy(); const sc = await Scenario.start({ ...demo, goals: [] }); if (dead) return; let at = 0, busy = false;
    const text = h('div.stack', { 'aria-live': 'polite' }), go = h('button.btn.main', { onclick: async () => { if (busy) return; busy = true; go.disabled = true; const [cmd] = demo.steps[at]; await ws.term.submit(ws.term.now, cmd); at++; busy = false; draw(); } });
    const draw = () => { const [cmd, why] = demo.steps[at] ?? []; fill(text, at > 0 && h('p.clue', h('code', demo.steps[at - 1][0]), h('br'), rich(demo.steps[at - 1][1])), cmd ? h('p', h('strong', `Step ${at + 1} of ${demo.steps.length}. `), 'Next command: ', h('code', cmd)) : h('p', h('strong', 'That was the demonstration. '), 'The repository is yours now. Type any Git command and watch the picture.')); go.disabled = false; go.hidden = !cmd; if (cmd) fill(go, icon('play'), 'Run this step'); };
    ws = workspace({ world: sc.world, cwd: sc.cwd, progress, panel: 'git', suggestions: true, brief: [h('h2', demo.title), h('p', demo.about), text, go, h('button.btn.tiny', { onclick: start }, icon('reset'), 'Start over')] }); draw(); fill(host, ws.el);
  };
  start();
  return { wide: true, el: h('div.stack', h('header.head', h('h1', 'Git visualizer'), h('p', 'The Git panel shows the real state of the simulated repository. Follow a demonstration, or type your own commands.')), h('nav.row', { 'aria-label': 'Demonstrations' }, DEMOS.map((d) => h('a.btn.tiny', { class: d === demo ? 'main' : '', href: '#demo-' + d.id, 'aria-current': d === demo ? 'page' : null }, h('span', { style: { fontFamily: 'var(--mono)' } }, d.title)))), host), destroy: () => { dead = true; ws?.destroy(); } };
}
