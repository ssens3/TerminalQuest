import { MISSIONS, CHALLENGES } from '../data/missions.js';
import { CASES } from '../data/debug-cases.js';
import { COURSES } from '../data/lessons/index.js';
const n = (o) => Object.keys(o).length, count = (p, k) => p.counters[k] ?? 0, course = (p, id) => COURSES.find((c) => c.id === id).lessons.every((l) => p.lessons[l.id]);
/** now/of give a progress bar. An achievement is earned when now reaches of. */
export const ACHIEVEMENTS = [
  { id: 'first-command', icon: 'prompt', title: 'First Command', about: 'Run a command.', now: (p) => Math.min(1, n(p.commands)), of: 1 },
  { id: 'terminal-explorer', icon: 'compass', title: 'Terminal Explorer', about: 'Use 15 different commands.', now: (p) => n(p.commands), of: 15 },
  { id: 'path-finder', icon: 'path', title: 'Path Finder', about: 'Finish the course on navigation and files.', now: (p) => (course(p, 'files') ? 1 : 0), of: 1 },
  { id: 'three-shells', icon: 'layers', title: 'Polyglot', about: 'Run commands in Bash, PowerShell and CMD.', now: (p) => ['bash', 'ps', 'cmd'].filter((s) => count(p, 'shell-' + s)).length, of: 3 },
  { id: 'npm-beginner', icon: 'box', title: 'npm Beginner', about: 'Install the packages of a project.', now: (p) => Math.min(1, count(p, 'npm-install')), of: 1 },
  { id: 'dependency-manager', icon: 'boxes', title: 'Dependency Manager', about: 'Finish the npm course.', now: (p) => COURSES.find((c) => c.id === 'npm').lessons.filter((l) => p.lessons[l.id]).length, of: COURSES.find((c) => c.id === 'npm').lessons.length },
  { id: 'first-commit', icon: 'commit', title: 'First Commit', about: 'Record a commit.', now: (p) => Math.min(1, count(p, 'git-commit')), of: 1 },
  { id: 'branch-creator', icon: 'branch', title: 'Branch Creator', about: 'Create 3 branches.', now: (p) => count(p, 'git-branch'), of: 3 },
  { id: 'git-explorer', icon: 'eye', title: 'Git Explorer', about: 'Use 10 different Git commands.', now: (p) => Object.keys(p.commands).filter((c) => c.startsWith('git ')).length, of: 10 },
  { id: 'github-contributor', icon: 'cloud', title: 'GitHub Contributor', about: 'Merge a pull request on the simulated GitHub.', now: (p) => Math.min(1, count(p, 'pull-merged')), of: 1 },
  { id: 'debugging-detective', icon: 'search', title: 'Debugging Detective', about: 'Close 5 debugging cases.', now: (p) => n(p.cases), of: 5 },
  { id: 'case-closed', icon: 'check', title: 'All Cases Closed', about: 'Close every debugging case.', now: (p) => n(p.cases), of: CASES.length },
  { id: 'conflict-survivor', icon: 'merge', title: 'Merge Conflict Survivor', about: 'Resolve a merge conflict.', now: (p) => Math.min(1, count(p, 'conflict-solved')), of: 1 },
  { id: 'mission-complete', icon: 'flag', title: 'Mission Complete', about: 'Finish all twelve missions.', now: (p) => n(p.missions), of: MISSIONS.length },
  { id: 'real-world', icon: 'globe', title: 'Out in the World', about: 'Finish every project challenge.', now: (p) => n(p.challenges), of: CHALLENGES.length },
  { id: 'week-streak', icon: 'flame', title: 'Good Habit', about: 'Practise 7 days in a row.', now: (p, s) => s, of: 7 },
];
/** Marks newly earned achievements and returns them. */
export function award(progress) {
  const p = progress.data, s = progress.streak(), fresh = ACHIEVEMENTS.filter((a) => !p.achievements[a.id] && a.now(p, s) >= a.of);
  for (const a of fresh) p.achievements[a.id] = Date.now();
  if (fresh.length) progress.save('achievement');
  return fresh;
}
