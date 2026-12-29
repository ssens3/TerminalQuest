// Plays every mission, case, challenge and lesson practice by every listed route.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Scenario } from '../js/missions/engine.js';
import { MISSIONS, CHALLENGES } from '../js/data/missions.js';
import { CASES } from '../js/data/debug-cases.js';
import { LESSONS } from '../js/data/lessons/index.js';
import { DRILLS } from '../js/data/exercises.js';
import { createHubRepo, openPull, mergePull } from '../js/git/hub.js';
import { machine } from './helpers.mjs';

const practices = LESSONS.filter((l) => l.practice).map((l) => ({ ...l.practice, id: 'lesson-' + l.id }));
const ids = new Set();
for (const def of [...MISSIONS, ...CHALLENGES, ...CASES, ...DRILLS, ...practices]) {
  test(def.id, async (t) => {
    assert.ok(!ids.has(def.id), 'id is unique'); ids.add(def.id);
    assert.ok(def.solutions?.length, 'has a solution'); assert.ok(def.hints?.length, 'has hints');
    const idle = await Scenario.start(def); idle.attach(machine({ world: idle.world }).sh);
    assert.ok(!idle.finished && idle.done.size < def.goals.length, 'is not solved at the start');
    for (const [n, sol] of def.solutions.entries()) await t.test(`route ${n + 1}`, async () => {
      const s = await Scenario.start(def), run = sol.run ?? sol;
      const edits = [], m = machine({ world: s.world, profile: sol.sh ?? 'bash', edits, answers: sol.answers ?? [] });
      let result = null; s.events.on('complete', (r) => { result = r; }); s.events.on('fixed', (r) => { result = r; });
      s.attach(m.sh);
      for (const step of run) {
        if (typeof step === 'string') { const r = await m.run(step); if (process.env.SHOW) console.log(`$ ${step}\n${r.all}`); }
        else if (step.edit) { const [cmd, a, b] = step.edit; edits.push((text) => { const next = text.replace(a, () => b); assert.notEqual(next, text, 'the edit changes something'); return next; }); await m.run(cmd); }
        else if (step.hub === 'create') createHubRepo(s.world, 'sam-learner/' + (step.name ?? 'garden-club'));
        else if (step.hub === 'pull') openPull(s.world, 'sam-learner/garden-club', { from: step.from, title: 'Add page' });
        else if (step.hub === 'merge') assert.deepEqual(mergePull(s.world, 'sam-learner/garden-club', step.n), []);
      }
      assert.ok(result, 'completed. Still open: ' + def.goals.filter((_, i) => !s.done.has(i)).map((g) => g.text).join('; '));
      if (def.cause) { if (n === 0) assert.ok(def.clues.length === s.clues.size, 'found every clue: missing ' + def.clues.filter((c) => !s.clues.has(c.id)).map((c) => c.id)); assert.ok(s.answerCause(def.cause.answer)); }
    });
  });
}
