// Plain hash routes, such as #lesson-pipes. They work on GitHub Pages without any server rules.
import { h } from '../components/dom.js';
import { dashboard } from './dashboard.js';
import { learnView, lessonView } from '../lessons/view.js';
import { missionsView, missionView, challengesView, challengeView } from '../missions/view.js';
import { casesView, caseView } from '../debugging/view.js';
import { exercisesView, drillView } from '../exercises/view.js';
import { referenceView } from '../reference/view.js';
import { freePlayView } from '../gamemodes/free-play.js';
import { gitLabView } from '../gamemodes/git-lab.js';
import { achievementsView, profileView } from '../progress/view.js';
export const ROUTES = {
  home: dashboard, learn: learnView, course: learnView, lesson: lessonView, missions: missionsView, mission: missionView, challenges: challengesView, challenge: challengeView, debugging: casesView, case: caseView, exercises: exercisesView, drill: drillView,
  reference: referenceView, cmd: referenceView, compare: (c) => referenceView({ ...c, id: null, compare: c.id }), play: freePlayView, git: gitLabView, demo: gitLabView, achievements: achievementsView, profile: profileView,
};
export function router(main, ctx, after) {
  let current = null, shown = null;
  const go = () => {
    const hash = decodeURIComponent(location.hash.slice(1)) || 'home', [, name, id] = /^([a-z]+)(?:-(.+))?$/.exec(hash) ?? [null, 'home', null];
    current?.destroy?.(); let v = null;
    try { v = ROUTES[name]?.({ ...ctx, id: id ?? null, rerender: go }) ?? null; } catch (e) { console.error(e); v = { el: h('div.stack', h('h1', 'This page could not be shown'), h('p', e.message), h('a.btn', { href: '#home' }, 'Dashboard')) }; }
    current = v ?? { el: h('div.stack', h('h1', 'Nothing here'), h('p', 'This address does not lead to a page.'), h('div', h('a.btn.main', { href: '#home' }, 'Dashboard'))) };
    main.replaceChildren(current.el); main.classList.toggle('wide', !!current.wide); document.getElementById('app').classList.toggle('slim', !!current.wide); document.title = (current.el.querySelector('h1')?.textContent ?? 'TerminalQuest') + ' · TerminalQuest';
    if (!current.keepScroll) scrollTo(0, 0); if (shown !== null && !current.wide) main.focus({ preventScroll: true }); shown = hash; after(hash);
  };
  addEventListener('hashchange', go); go();
}
