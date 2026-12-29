import test from 'node:test';
import assert from 'node:assert/strict';
import { LESSONS, COURSES, lessonById } from '../js/data/lessons/index.js';
import { byName, COMPARE } from '../js/data/commands.js';
import { MISSIONS, CHALLENGES } from '../js/data/missions.js';
import { CASES } from '../js/data/debug-cases.js';
import { SKILLS } from '../js/data/skills.js';
import { EXERCISES } from '../js/data/exercises.js';
import { demoWorld } from '../js/missions/builder.js';
import { machine } from './helpers.mjs';

test('every lesson has its ten parts and valid links', () => {
  assert.equal(new Set(LESSONS.map((l) => l.id)).size, LESSONS.length); assert.ok(COURSES.every((c) => c.lessons.length));
  for (const l of LESSONS) {
    for (const k of ['concept', 'purpose', 'explain', 'syntax', 'examples', 'mistakes', 'practical', 'practice', 'related', 'flow']) assert.ok(l[k]?.length || l[k]?.steps || l[k]?.goals, `${l.id} lacks ${k}`);
    for (const r of l.related) assert.ok(lessonById(r), `${l.id} → ${r}`); for (const c of l.cmds) assert.ok(byName(c), `${l.id} → command ${c}`); if (l.compare) assert.ok(COMPARE.some((c) => c.id === l.compare));
  }
});
test('lesson examples produce output', async () => {
  for (const l of LESSONS) for (const e of l.examples) {
    const { world, cwd } = await demoWorld(), m = machine({ world, profile: e.sh ?? 'bash' }); m.sh.cwd = cwd; let all = '', last;
    for (const c of e.run) { last = await m.run(c); all += last.all; }
    assert.ok((e.all ? all : last.all).trim() || /status -s/.test(e.run.at(-1)), `${l.id}: ${e.run.at(-1)} prints nothing`); if (process.env.SHOW) console.log(`\n[${l.id}] ${e.note}\n$ ${e.run.join('\n$ ')}\n${e.all ? all : last.all}`);
  }
});
test('every skill that content uses is known, taught and practised', () => {
  const used = [...LESSONS, ...MISSIONS, ...CHALLENGES, ...CASES, ...EXERCISES].flatMap((x) => x.skills ?? [x.skill]);
  for (const s of new Set(used)) assert.ok(SKILLS[s], 'unknown skill ' + s); for (const s of Object.keys(SKILLS)) assert.ok(LESSONS.some((l) => l.skills.includes(s)), 'no lesson for ' + s);
});
test('exercises are well formed', async () => {
  const ids = new Set(), types = new Set();
  for (const x of EXERCISES) {
    assert.ok(!ids.has(x.id), x.id); ids.add(x.id); types.add(x.type); assert.ok(x.q && x.why && x.skill, x.id);
    if (['choice', 'multi', 'output', 'error', 'scenario'].includes(x.type)) { const a = [x.a].flat(); assert.ok(x.o.length >= 3 && a.every((i) => x.o[i]), x.id); if (x.type === 'multi') assert.ok(a.length > 1, x.id); assert.equal(new Set(x.o).size, x.o.length, x.id); }
    if (x.type === 'order') assert.ok(x.steps.length >= 3, x.id); if (x.type === 'command') assert.ok(x.accept.length, x.id);
    if (x.runs) { const { world, cwd } = await demoWorld(), m = machine({ world }); m.sh.cwd = cwd; let r; for (const c of x.runs) r = await m.run(c); assert.equal(r.all.trim(), x.o[x.a].trim(), x.id); }
  }
  assert.deepEqual([...types].sort(), ['choice', 'command', 'error', 'multi', 'order', 'output', 'scenario']);
});
