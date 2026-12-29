import test from 'node:test';
import assert from 'node:assert/strict';
import { Progress, merge, empty, today } from '../js/progress/store.js';
import { award, ACHIEVEMENTS } from '../js/progress/achievements.js';
import { recommend, weakness, dailyChallenge, missionOpen } from '../js/progress/recommend.js';
import { MISSIONS } from '../js/data/missions.js';
import { ERRORS, explainError } from '../js/data/error-guide.js';
import { SKILLS } from '../js/data/skills.js';
import { complete, commonPrefix } from '../js/terminal/completion.js';
import { suggest } from '../js/terminal/suggest.js';
import { machine } from './helpers.mjs';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
test('progress survives a reload', () => { const s = memory(), p = new Progress(s); p.complete('lessons', 'pipes', 30); p.toggle('bookmarks', 'ls'); const q = new Progress(s); assert.equal(q.data.xp, 30); assert.ok(q.has('bookmarks', 'ls')); });
test('XP is awarded once, and improvements add the difference', () => { const p = new Progress(memory()); assert.equal(p.complete('missions', 'a', 40).gain, 40); assert.equal(p.complete('missions', 'a', 40).gain, 0); assert.equal(p.complete('missions', 'a', 50).gain, 10); assert.equal(p.data.xp, 50); });
test('levels', () => { assert.equal(Progress.level(0).n, 1); assert.equal(Progress.level(99).n, 1); assert.equal(Progress.level(100).n, 2); assert.equal(Progress.level(299).n, 2); assert.equal(Progress.level(300).n, 3); });
test('streak counts days in a row and forgives an unfinished today', () => { const p = new Progress(memory()), d = new Date(2026, 5, 10, 12); for (const n of [1, 2, 3]) p.data.days[today(new Date(2026, 5, 10 - n))] = 1; assert.equal(p.streak(d), 3); p.data.days[today(d)] = 1; assert.equal(p.streak(d), 4); delete p.data.days['2026-06-08']; assert.equal(p.streak(d), 2); });
test('merging two devices loses nothing and is stable', () => {
  const a = empty(), b = empty(); a.lessons.x = { xp: 20, t: 1 }; a.xp = 20; a.updated = 5; a.bookmarks.ls = 10; b.lessons.y = { xp: 30, t: 2 }; b.missions.m = { xp: 40, t: 3 }; b.xp = 70; b.updated = 9; b.bookmarks.ls = -20; b.prefs = { ...b.prefs, theme: 'dark', at: 7 };
  const m = merge(a, b), r = merge(b, a); assert.equal(m.xp, 90); assert.deepEqual(Object.keys(m.lessons).sort(), ['x', 'y']); assert.equal(m.bookmarks.ls, -20); assert.equal(m.prefs.theme, 'dark'); assert.equal(r.xp, m.xp); assert.deepEqual(merge(m, m), m);
});
test('a damaged save does not break the app', () => { const s = memory(); s.setItem('tq.progress.v1', '{oops'); assert.equal(new Progress(s).data.xp, 0); });
test('achievements are earned once', () => { const p = new Progress(memory()); p.command('ls'); assert.deepEqual(award(p).map((a) => a.id), ['first-command']); assert.equal(award(p).length, 0); assert.equal(new Set(ACHIEVEMENTS.map((a) => a.id)).size, ACHIEVEMENTS.length); });
test('repeated staging mistakes lead to staging material', () => { const p = new Progress(memory()); for (let i = 0; i < 4; i++) p.skill('staging', false); assert.equal(weakness(p.data)[0].id, 'staging'); const r = recommend(p.data); assert.match(r[0].href, /staging-and-commits/); assert.match(r[0].why, /mistakes/); });
test('a new learner gets a sensible start, and missions unlock in order', () => { const p = new Progress(memory()); assert.ok(recommend(p.data).length >= 2); assert.ok(missionOpen(p.data, MISSIONS[0])); assert.ok(!missionOpen(p.data, MISSIONS[1])); p.complete('missions', MISSIONS[0].id, 1); assert.ok(missionOpen(p.data, MISSIONS[1])); });
test('the daily challenge is stable within a day', () => { const d = new Date(2027, 0, 5); assert.deepEqual(dailyChallenge(d), dailyChallenge(new Date(2027, 0, 5, 23))); });
test('common errors are explained', async () => {
  for (const e of ERRORS) assert.ok(SKILLS[e.skill], e.id);
  const cases = [['cd nowhere', 'enoent'], ['lss', 'not-found'], ['git status', 'not-repo'], ['npm install', 'no-pkg'], ['curl localhost:9', 'connect'], ['cat Documents', 'is-dir'], ['cd a b', 'args'], ['ls --nope', 'option'], ['mkdir Documents', 'exists'], ['cat /etc/shadow', 'denied'], ['git clone https://github.com/a/b.git', 'repo-404']];
  for (const [line, id] of cases) { const r = await machine().run(line); assert.equal(explainError(line, r.err, r.code)?.id, id, line + ' → ' + r.err); }
  const m = machine(); await m.all(['git init', 'touch a']); let r = await m.run('git commit -m x'); assert.equal(explainError('git commit -m x', r.err, r.code)?.id, 'nothing-staged');
  await m.all(['git add .', 'git commit -m x']); r = await m.run('git push'); assert.equal(explainError('git push', r.err, r.code)?.id, 'no-dest');
  const w = machine({ profile: 'ps' }); r = await w.run('ls -la'); assert.equal(explainError('ls -la', r.err, r.code)?.id, 'unix-in-ps');
});
test('completion', async () => {
  const m = machine(); await m.all(['mkdir -p "projects/My App" projects/api', 'cd projects', 'touch notes.txt']); const c = (t) => complete(m.sh, t);
  assert.deepEqual(c('cd ap').options, ['api/']); assert.deepEqual(c('cat no').options, ['notes.txt ']); assert.deepEqual(c('cd M').options, ['"My App/']); assert.ok(c('git sta').options.includes('status ')); assert.ok(c('ls && who').options.includes('whoami ')); assert.deepEqual(c('cat ~/projects/no').options, ['~/projects/notes.txt ']);
  await m.all(['cd api', 'npm init -y', 'git init', 'git commit --allow-empty -m x', 'git branch login']); assert.deepEqual(c('git switch lo').options, ['login ']); assert.deepEqual(c('npm run t').options, ['test ']); assert.equal(commonPrefix(['stash ', 'status ']), 'sta');
});
test('suggestions follow the situation', async () => {
  const m = machine(); await m.all(['cd projects', 'npm create vite@latest app -- --template vanilla', 'cd app']); const has = (re) => suggest(m.sh).some((s) => re.test(s.cmd)); assert.ok(has(/^npm install/)); assert.ok(has(/^git init/)); await m.all(['npm install', 'git init']); assert.ok(has(/^git add/)); await m.run('git add .'); assert.ok(has(/^git commit/));
});
