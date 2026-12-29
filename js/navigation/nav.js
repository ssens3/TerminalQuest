import { h, fill, icon } from '../components/dom.js';
const GROUPS = [['Learn', [['home', 'Dashboard', 'home'], ['learn', 'Learn', 'book'], ['exercises', 'Exercises', 'quiz'], ['reference', 'Command reference', 'list']]], ['Play', [['missions', 'Missions', 'flag'], ['challenges', 'Project challenges', 'box'], ['debugging', 'Debugging', 'search'], ['play', 'Free play', 'prompt'], ['git', 'Git visualizer', 'branch']]], ['You', [['achievements', 'Achievements', 'medal'], ['profile', 'Profile and settings', 'user']]]];
const PARENT = { lesson: 'learn', course: 'learn', mission: 'missions', challenge: 'challenges', case: 'debugging', drill: 'exercises', exercises: 'exercises', cmd: 'reference', compare: 'reference', demo: 'git' };
export function navigation({ progress, cloud }) {
  const side = h('aside.side', { id: 'side' }), veil = h('div.veil', { hidden: true, onclick: () => toggle(false) }), brand = () => h('a.brand', { href: '#home' }, h('img', { src: 'assets/icon.svg', alt: '', width: 34, height: 34 }), h('span', 'TerminalQuest'));
  const xp = h('a.tag.sun.xp', { href: '#profile' }), burger = h('button.btn.quiet', { 'aria-label': 'Menu', 'aria-expanded': 'false', 'aria-controls': 'side', onclick: () => toggle(!side.classList.contains('open')), style: { padding: '8px' } }, icon('menu')), top = h('header.top', burger, brand(), xp);
  const toggle = (on) => { side.classList.toggle('open', on); veil.hidden = !on; burger.setAttribute('aria-expanded', String(on)); if (on) side.querySelector('a')?.focus(); };
  veil.addEventListener('keydown', (e) => e.key === 'Escape' && toggle(false)); side.addEventListener('keydown', (e) => e.key === 'Escape' && toggle(false));
  const draw = (route) => {
    const [r] = (route ?? draw.last ?? 'home').split('-'), cur = PARENT[r] ?? r; draw.last = route ?? draw.last;
    fill(side, brand(), GROUPS.map(([t, l]) => h('nav.nav', { 'aria-label': t }, h('h2', t), l.map(([id, label, ic]) => h('a', { href: '#' + id, title: label, 'aria-current': id === cur ? 'page' : null }, icon(ic), h('span', label))))), h('div.account', cloud.user ? [h('span.who', cloud.user.photoURL ? h('img', { src: cloud.user.photoURL, alt: '', referrerpolicy: 'no-referrer' }) : icon('user'), cloud.user.displayName ?? 'Signed in'), h('span.muted', 'Progress is synchronised')] : cloud.ready ? h('button.btn.tiny', { onclick: () => cloud.signIn() }, 'Sign in with Google') : [h('span.who', icon('user'), 'Guest'), h('span.muted', 'Saved in this browser')]));
    fill(xp, `Level ${progress.level.n} · ${progress.data.xp} XP`);
  };
  draw('home'); cloud.events.on('change', () => draw()); progress.events.on('change', () => fill(xp, `Level ${progress.level.n} · ${progress.data.xp} XP`));
  return { side, top, veil, draw, close: () => toggle(false) };
}
