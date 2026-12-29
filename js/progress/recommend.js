// Recommendations from the learner's own record. No outside service is involved.
import { COURSES, LESSONS } from '../data/lessons/index.js';
import { MISSIONS, CHALLENGES } from '../data/missions.js';
import { CASES } from '../data/debug-cases.js';
import { EXERCISES, DRILLS } from '../data/exercises.js';
import { SKILLS } from '../data/skills.js';
import { today } from './store.js';

/** How shaky a skill is: recent mistakes that have not been balanced by successes. */
export function weakness(p, now = Date.now()) {
  return Object.entries(p.skills).map(([id, s]) => { const days = (now - s.t) / 864e5; return { id, name: SKILLS[id] ?? id, bad: s.bad, good: s.good, score: (s.bad - s.good * 0.7) * Math.exp(-days / 21) }; }).filter((s) => s.bad >= 2 && s.score > 0.8).sort((a, b) => b.score - a.score);
}
export const missionOpen = (p, m) => { const i = MISSIONS.indexOf(m); return i === 0 || !!p.missions[m.id] || !!p.missions[MISSIONS[i - 1].id]; };
export const nextLesson = (p) => LESSONS.find((l) => !p.lessons[l.id]) ?? null;
/** The lesson after the most recent one, or the first open lesson. */
export function continueLesson(p) {
  const last = p.last && LESSONS.find((l) => l.id === p.last); if (last && !p.lessons[last.id]) return last;
  const c = last && COURSES.find((x) => x.id === last.course); return c?.lessons.find((l) => !p.lessons[l.id]) ?? nextLesson(p);
}
export function recommend(p, limit = 3) {
  const out = [], add = (r) => { if (!out.some((o) => o.href === r.href)) out.push(r); };
  for (const w of weakness(p).slice(0, 2)) {
    const why = `${w.name} caused ${w.bad} mistakes so far`, teach = LESSONS.filter((l) => l.skills[0] === w.id || l.skills.includes(w.id)), fresh = teach.find((l) => !p.lessons[l.id]);
    if (fresh) add({ kind: 'Lesson', title: fresh.title, href: '#lesson-' + fresh.id, why });
    const drill = [...MISSIONS.filter((m) => missionOpen(p, m)).map((m) => ({ kind: 'Mission', href: '#mission-' + m.id, m, done: p.missions[m.id] })), ...CASES.map((m) => ({ kind: 'Debugging case', href: '#case-' + m.id, m, done: p.cases[m.id] })), ...DRILLS.map((m) => ({ kind: 'Drill', href: '#drill-' + m.id, m, done: p.drills[m.id] }))].find((x) => x.m.skills.includes(w.id) && !x.done);
    if (drill) add({ kind: drill.kind, title: drill.m.title, href: drill.href, why });
    else if (!fresh) { const l = teach[0]; if (l) add({ kind: 'Repeat', title: l.title, href: '#lesson-' + l.id, why }); }
    if (EXERCISES.some((x) => x.skill === w.id && !p.exercises[x.id]?.ok)) add({ kind: 'Exercises', title: `Questions about ${w.name.toLowerCase()}`, href: '#exercises-' + w.id, why });
  }
  const mission = MISSIONS.find((m) => !p.missions[m.id]);
  if (mission) { const need = LESSONS.find((l) => l.skills.some((s) => mission.skills.includes(s))), ready = !need || p.lessons[need.id]; add(ready || !Object.keys(p.lessons).length && mission === MISSIONS[0] ? { kind: 'Mission', title: mission.title, href: '#mission-' + mission.id, why: ready && need ? 'You know what it needs' : 'The first one, and a good way to start' } : { kind: 'Lesson', title: need.title, href: '#lesson-' + need.id, why: `Prepares you for the mission "${mission.title}"` }); }
  for (const c of COURSES) { const done = c.lessons.filter((l) => p.lessons[l.id]).length, left = c.lessons.length - done; if (done && left && left <= 2) { const l = c.lessons.find((x) => !p.lessons[x.id]); add({ kind: 'Lesson', title: l.title, href: '#lesson-' + l.id, why: `${left === 1 ? 'The last lesson' : 'Two lessons left'} in ${c.title}` }); } }
  const kase = CASES.find((k) => !p.cases[k.id] && k.skills.every((s) => LESSONS.some((l) => l.skills.includes(s) && p.lessons[l.id]))); if (kase) add({ kind: 'Debugging case', title: kase.title, href: '#case-' + kase.id, why: 'Uses what you have learned' });
  const next = nextLesson(p); if (next) add({ kind: 'Lesson', title: next.title, href: '#lesson-' + next.id, why: 'Next in the course' });
  const ch = CHALLENGES.find((c) => !p.challenges[c.id]); if (ch && Object.keys(p.missions).length >= 4) add({ kind: 'Challenge', title: ch.title, href: '#challenge-' + ch.id, why: 'Combines several courses' });
  return out.slice(0, limit);
}
/** The same small task for everyone on the same day. */
export function dailyChallenge(date = new Date()) {
  const key = today(date), seed = [...key].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7), pool = [...DRILLS.map((d) => ({ href: '#drill-' + d.id, title: d.title, kind: d.kind === 'terminal' ? 'Terminal challenge' : 'Troubleshooting', id: d.id })), ...CASES.filter((c) => c.level === 'beginner').map((c) => ({ href: '#case-' + c.id, title: c.title, kind: 'Debugging case', id: c.id }))];
  return { ...pool[seed % pool.length], key, bonus: 15 };
}
