import { h, fill, icon, rich, toast } from '../components/dom.js';
import { EXERCISES, DRILLS } from '../data/exercises.js';
import { SKILLS } from '../data/skills.js';
import { lessonById } from '../data/lessons/index.js';
import { player } from '../missions/player.js';
import { celebrate } from '../progress/tracker.js';

export const TYPES = { choice: 'Multiple choice', multi: 'Several answers', command: 'Type the command', output: 'Predict the output', error: 'Find the error', order: 'Put in order', scenario: 'Scenario' };
const XP = { choice: 5, scenario: 6, output: 7, error: 7, multi: 8, command: 8, order: 8 };
/** Is this answer right? given: index | [indexes] | text | [order] */
export function grade(x, given) {
  if (x.type === 'command') { const t = String(given).trim().replace(/\s+/g, ' ').replace(/^\$ /, ''); return x.accept.some((re) => re.test(t)); }
  if (x.type === 'order') { const want = [x.steps.map((_, i) => i), ...(x.accept ?? [])]; return want.some((w) => w.every((v, i) => v === given[i])); }
  const want = [x.a].flat(), got = [given].flat(); return want.length === got.length && want.every((i) => got.includes(i));
}
const shuffle = (list, seed) => { const a = [...list]; let s = seed; for (let i = a.length - 1; i > 0; i--) { s = (s * 1103515245 + 12345) >>> 0; const j = s % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export function exercisesView({ progress, id }) {
  const p = progress.data, ok = (x) => p.exercises[x.id]?.ok; let type = 'all', skill = id && SKILLS[id] ? id : 'all', state = 'open';
  const sel = (idn, label, opts, set) => { const s = h('select', { id: idn, 'aria-label': label, onchange: () => { set(s.value); draw(); } }, opts.map(([v, t]) => h('option', { value: v, selected: v === (idn === 'ex-skill' ? skill : idn === 'ex-state' ? state : type) }, t))); return s; };
  const count = h('p.muted'), start = h('button.btn.main', { onclick: () => run(pool()) }, icon('play'), 'Start'), stage = h('div'), pool = () => EXERCISES.filter((x) => (type === 'all' || x.type === type) && (skill === 'all' || x.skill === skill) && (state === 'all' || !ok(x)));
  const draw = () => { const n = pool().length; count.textContent = n ? `${n} ${n === 1 ? 'question' : 'questions'} match. Rounds have up to 8.` : 'No questions match. Choose "All" to repeat ones you have solved.'; start.disabled = !n; };
  const setup = h('section.card.stack', h('h2', 'Questions'), h('div.row', sel('ex-type', 'Kind', [['all', 'Every kind'], ...Object.entries(TYPES)], (v) => { type = v; }), sel('ex-skill', 'Topic', [['all', 'Every topic'], ...[...new Set(EXERCISES.map((x) => x.skill))].map((s) => [s, SKILLS[s]])], (v) => { skill = v; }), sel('ex-state', 'Which', [['open', 'Not solved yet'], ['all', 'All']], (v) => { state = v; })), count, h('div', start));
  const run = (list) => {
    const seed = Date.now() % 1e6, round = shuffle(list, seed).slice(0, 8); let i = 0, right = 0, gained = 0; setup.hidden = true;
    const show = () => { if (i >= round.length) { fill(stage, h('div.done-card', h('h3', `${right} of ${round.length} right`), h('p', gained ? `You earned ${gained} XP.` : 'No new XP this time.'), h('div.row', h('button.btn.main', { onclick: () => { fill(stage); setup.hidden = false; draw(); } }, 'Choose another round')))); return; } fill(stage, question(round[i], { progress, n: i + 1, of: round.length, seed: seed + i, done: (good, xp) => { if (good) right++; gained += xp; }, next: () => { i++; show(); stage.scrollIntoView({ block: 'nearest' }); } })); };
    show();
  };
  draw(); const solved = EXERCISES.filter(ok).length;
  const drills = (kind) => h('ul.trail', DRILLS.filter((d) => d.kind === kind).map((d) => h('li', h('a.card.stop', { class: p.drills[d.id] ? 'ok' : '', href: '#drill-' + d.id }, h('span.num', icon(p.drills[d.id] ? 'check' : kind === 'terminal' ? 'prompt' : 'wrench')), h('h3', d.title), h('p', rich(d.objective)), h('div.row', h('span.tag.sun', `${d.xp} XP`))))));
  return { el: h('div.stack', { style: { gap: '26px' } }, h('header.head', h('h1', 'Exercises'), h('p', `Check what you know. ${solved} of ${EXERCISES.length} questions solved.`)), setup, stage, h('section.stack', h('h2', 'Terminal challenges'), drills('terminal')), h('section.stack', h('h2', 'Troubleshooting'), drills('trouble'))) };
}
function question(x, { progress, n, of, seed, done, next }) {
  const multi = x.type === 'multi', result = h('div', { 'aria-live': 'polite' }); let given = null, body, check = h('button.btn.main', { type: 'submit' }, 'Check'), marks = () => {};
  if (x.type === 'command') { const input = h('input', { type: 'text', id: 'answer-' + x.id, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Your command', style: { width: '100%', fontFamily: 'var(--mono)' }, placeholder: '$' }); body = input; given = () => input.value; marks = () => { input.disabled = true; }; queueMicrotask(() => input.focus()); } else if (x.type === 'order') {
    let order = shuffle(x.steps.map((_, i) => i), seed + 3); if (order.every((v, i) => v === i)) order.reverse(); const ol = h('ol.order'); let locked = false;
    const draw = () => fill(ol, order.map((s, i) => h('li', h('span', x.steps[s]), !locked && [-1, 1].map((d) => h('button', { type: 'button', disabled: i + d < 0 || i + d >= order.length, 'aria-label': `Move ${x.steps[s]} ${d < 0 ? 'up' : 'down'}`, onclick: () => { [order[i], order[i + d]] = [order[i + d], order[i]]; draw(); ol.children[i + d]?.querySelectorAll('button')[d < 0 ? 0 : 1]?.focus(); } }, icon(d < 0 ? 'up' : 'down'))))));
    draw(); body = ol; given = () => [...order]; marks = (good) => { locked = true; if (!good) order = x.steps.map((_, i) => i); draw(); for (const li of ol.children) li.classList.add('good'); };
  } else {
    const order = shuffle(x.o.map((_, i) => i), seed + 1), inputs = [], opts = order.map((i) => { const inp = h('input', { type: multi ? 'checkbox' : 'radio', name: 'q', value: String(i), id: `o-${x.id}-${i}` }); inputs[i] = inp; return h('label.opt', { 'data-i': String(i) }, inp, h('span', x.type === 'output' ? h('pre', x.o[i]) : rich(x.o[i]))); });
    body = h('fieldset.opts', h('legend.sr', x.q), opts); given = () => { const g = inputs.flatMap((e, i) => (e.checked ? [i] : [])); return multi ? g : g[0]; };
    marks = () => { const right = [x.a].flat(); for (const o of opts) { const i = +o.dataset.i, on = inputs[i].checked; inputs[i].disabled = true; if (right.includes(i)) o.classList.add('good'); else if (on) o.classList.add('bad'); if (x.not?.[i]) o.lastChild.append(h('small', x.not[i])); } };
  }
  const submit = (e) => {
    e.preventDefault(); const g = given(); if (g === undefined || g === '' || (Array.isArray(g) && !g.length)) { toast('Choose an answer first.', 'quiz'); return; }
    const good = grade(x, g), old = progress.data.exercises[x.id]; let xp = 0; progress.skill(x.skill, good); progress.count(good ? 'ex-right' : 'ex-wrong');
    if (good) xp = progress.complete('exercises', x.id, old && !old.ok ? Math.ceil(XP[x.type] / 2) : XP[x.type], { ok: true }).gain; else { progress.data.exercises[x.id] = { ...old, ok: old?.ok ?? false, xp: old?.xp ?? 0, t: Date.now(), miss: (old?.miss ?? 0) + 1 }; progress.save('exercise'); }
    celebrate(progress); marks(good); check.hidden = true; done(good, xp); const les = lessonById(x.see);
    fill(result, h('div.answer', { class: good ? 'good' : '' }, h('div.row.between', h('h3', good ? 'Right' : 'Not quite'), xp ? h('span.tag.sun', `+${xp} XP`) : null), x.type === 'command' ? h('p', 'One good answer: ', h('code', x.show)) : null, x.type === 'multi' && !good ? h('p.small', 'All correct answers have to be selected, and no others.') : null, h('p', rich(x.why)), les && h('p.small', 'Related lesson: ', h('a', { href: '#lesson-' + les.id }, les.title)), h('div', h('button.btn.main', { type: 'button', onclick: next }, n === of ? 'See the result' : 'Next question', icon('arrow'))))); result.querySelector('button').focus({ preventScroll: true }); result.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  return h('form.card.quiz', { onsubmit: submit }, h('div.row.between', h('span.tag', TYPES[x.type]), h('span.small.muted', `${n} of ${of}`)), h('h2', rich(x.q)), x.code && h('pre.shot', x.code), multi && h('p', h('strong', 'More than one answer is right. '), 'Select all of them.'), body, h('div', check), result);
}
export function drillView({ progress, id }) {
  const d = DRILLS.find((x) => x.id === id); if (!d) return null; const pl = player({ def: d, box: 'drills', progress, next: { href: '#exercises', label: 'More exercises' } });
  return { wide: true, el: h('div.stack', h('header.head', h('p.crumb', h('a', { href: '#exercises' }, 'Exercises')), h('h1', d.title)), pl.el), destroy: pl.destroy };
}
