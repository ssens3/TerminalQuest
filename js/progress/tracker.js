// Watches a world and keeps the learner's record: commands used, mistakes, milestones.
import { find } from '../terminal/registry.js';
import { explainError } from '../data/error-guide.js';
import { award } from './achievements.js';
import { toast } from '../components/dom.js';

const nameOf = (line, profile) => { const w = line.trim().split(/\s+/); if (['git', 'npm'].includes(w[0])) return w[1] && !w[1].startsWith('-') ? `${w[0]} ${w[1] === 'i' ? 'install' : w[1]}` : w[0]; const c = find(profile, w[0]); return c ? c.alias ?? c.name : null; };
export function celebrate(progress) { for (const a of award(progress)) toast(`Achievement: ${a.title}`, a.icon); }
export function track(world, progress) {
  let conflicted = false;
  const offs = [
    world.events.on('command', (e) => {
      for (const part of e.line.split(/\s*(?:&&|\|\||;|\|)\s*/)) { const n = nameOf(part, e.profile); if (n) { progress.command(n); if (!e.code) progress.count('shell-' + e.profile); } }
      const err = explainError(e.line, e.error, e.code); if (err) { progress.skill(err.skill, false); progress.count('err-' + err.id); }
      if (!e.code && /git (switch (-c|--create)|checkout -b|branch [^-\s])/.test(e.line)) progress.count('git-branch');
      progress.save('command'); celebrate(progress);
    }),
    world.events.on('git', (e) => {
      const r = world.fs.node(e.root + '/.git')?.repo; if (!r) return;
      if (Object.keys(r.conflicts).length) conflicted = true;
      if (e.op === 'commit') { progress.count('git-commit'); const tip = r.objects[r.head.ref ? r.refs[r.head.ref] : r.head.hash]; if (conflicted && !Object.keys(r.conflicts).length && tip?.parents.length > 1) { progress.count('conflict-solved'); conflicted = false; } }
    }),
    world.events.on('npm', (e) => { if (e.op === 'install') progress.count('npm-install'); }),
    world.events.on('hub', (e) => { if (e.op === 'merge') { progress.count('pull-merged'); progress.save('hub'); celebrate(progress); } }),
  ];
  return () => offs.forEach((f) => f());
}
