// The terminal on screen: tabs, input line, history, completion, and the explanation strip below.
import { h, fill, icon, ansi, rich } from '../components/dom.js';
import { openEditor } from '../components/editor.js';
import { createShell } from './engine.js';
import { PROFILES } from './profiles.js';
import { complete, commonPrefix } from './completion.js';
import { suggest } from './suggest.js';
import { explainError } from '../data/error-guide.js';
import { byName } from '../data/commands.js';
import { closest } from '../core/util.js';
import { names, find } from './registry.js';
import { LESSONS } from '../data/lessons/index.js';

const LIMIT = 1500;
export class TerminalView {
  /** opts: world, cwd, prefs (get/set), onShell(shell), onClose(shell), onOutput(text), suggestions */
  constructor(opts) {
    Object.assign(this, opts); this.sessions = []; this.n = 0;
    this.tabs = h('div.tabs', { role: 'tablist', 'aria-label': 'Terminal sessions' });
    this.stop = h('button.tbtn.stop', { onclick: () => this.ctrlC(), title: 'Stop the running program (Ctrl+C)', hidden: true }, icon('stop'), 'Stop');
    this.pick = h('select', { id: 'shell-profile', 'aria-label': 'Shell', onchange: () => this.setProfile(this.pick.value) }, Object.values(PROFILES).map((p) => h('option', { value: p.id }, p.name)));
    this.body = h('div.screen', { onmouseup: () => { if (!String(getSelection())) this.focus(); } });
    this.coach = h('div.coach', { role: 'status', 'aria-live': 'polite' });
    this.keys = h('div.keys', [['Tab', () => this.tab()], ['↑', () => this.walk(-1)], ['↓', () => this.walk(1)], ['Ctrl+C', () => this.ctrlC()]].map(([t, f]) => h('button', { onpointerdown: (e) => { e.preventDefault(); f(); } }, t)));
    this.el = h('section.term', { 'aria-label': 'Simulated terminal' }, h('div.term-top', this.tabs, this.stop, this.pick, h('button.tbtn', { title: 'Copy the output', 'aria-label': 'Copy the output', onclick: (e) => this.copy(e.currentTarget) }, icon('copy')), h('button.tbtn', { title: 'Clear the screen (Ctrl+L)', 'aria-label': 'Clear the screen', onclick: () => { this.now.io.clear(); this.focus(); } }, icon('broom'))), this.body, this.keys, this.coach);
    this.applySize(); this.open();
  }
  applySize() { this.el.style.setProperty('--term-size', this.prefs('size') + 'px'); }
  open() {
    const s = { id: ++this.n, buffer: '', at: 0, busy: false };
    s.out = h('div.out', { role: 'log' }); s.status = h('div.status'); s.prompt = h('label.prompt'); s.ghost = h('div.ghost', { 'aria-hidden': 'true' });
    s.input = h('input', { type: 'text', id: `cmd-${s.id}-${Math.random().toString(36).slice(2, 6)}`, autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'send', 'aria-label': 'Command. Press Escape, then Tab to leave the terminal.' });
    s.prompt.htmlFor = s.input.id; s.line = h('div.line', s.prompt, h('div.field', s.ghost, s.input)); s.el = h('div', s.out, s.status, s.line);
    s.io = {
      write: (t, k) => this.write(s, t, k), clear: () => { s.out.replaceChildren(); }, status: (t) => { s.status.textContent = t; this.bottom(); },
      prompt: (q, o = {}) => this.ask(s, q, o), edit: (p, t, o) => openEditor(p, t, o), exit: () => queueMicrotask(() => this.close(s)), cols: 80,
    };
    s.shell = createShell(this.world, s.io, { profile: this.sessions.at(-1)?.shell.profile.id ?? this.prefs('profile'), safety: this.prefs('safety'), pace: this.prefs('pace') && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0.15 });
    if (this.cwd) s.shell.cwd = this.sessions.at(-1)?.shell.cwd ?? this.cwd;
    s.input.addEventListener('keydown', (e) => this.key(e, s)); s.input.addEventListener('input', () => this.ghost(s)); s.input.addEventListener('paste', (e) => this.paste(e, s));
    this.sessions.push(s); this.onShell?.(s.shell);
    this.write(s, s.shell.profile.banner, 'dim'); this.show(s); return s;
  }
  close(s) {
    if (s.shell.onInterrupt) s.shell.interrupt();
    if (this.sessions.length === 1) { this.write(s, 'This is the only session, so a new one starts here.\n', 'dim'); s.shell.exited = false; s.busy = false; this.draw(s); return; }
    this.sessions = this.sessions.filter((x) => x !== s); this.onClose?.(s.shell); if (this.now === s) this.show(this.sessions.at(-1)); else this.drawTabs();
  }
  show(s) { this.now = s; fill(this.body, s.el); this.pick.value = s.shell.profile.id; this.drawTabs(); this.draw(s); this.bottom(); if (this.el.isConnected) this.focus(); }
  drawTabs() {
    fill(this.tabs, this.sessions.map((s, i) => h('div.tab', { class: s === this.now ? 'on' : '' }, h('button', { role: 'tab', 'aria-selected': String(s === this.now), onclick: () => this.show(s) }, `${i + 1}: ${s.program ?? s.shell.profile.name}`), this.sessions.length > 1 && h('button.x', { 'aria-label': `Close session ${i + 1}`, onclick: () => this.close(s) }, '×'))), h('button.tbtn', { title: 'New terminal session', 'aria-label': 'New terminal session', onclick: () => this.open() }, icon('plus')));
  }
  setProfile(id) { const s = this.now; if (s.busy) { this.pick.value = s.shell.profile.id; return; } s.shell.setProfile(id); this.setPref('profile', id); this.write(s, '\n' + s.shell.profile.banner, 'dim'); this.drawTabs(); this.draw(s); this.coachText(h('span', h('strong', `Now in ${PROFILES[id].name}. `), PROFILES[id].notes.join('. ') + '.')); this.focus(); }
  focus() { this.now.input.focus({ preventScroll: true }); }
  bottom() { this.body.scrollTop = this.body.scrollHeight; }

  write(s, text, kind = 'out') {
    const nodes = ansi(text, { err: 'err', dim: 'a-dim', sim: 'sim' }[kind] ?? ''); if (kind === 'err') (s.errs ??= []).push(...nodes); s.out.append(...nodes); this.onOutput?.(text);
    while (s.out.childNodes.length > LIMIT) s.out.firstChild.remove(); if (s === this.now) this.bottom();
  }
  draw(s) {
    const parts = s.ask ? [['', s.ask.label]] : s.busy ? [] : s.buffer ? [['', s.shell.profile.more]] : s.shell.promptParts;
    fill(s.prompt, parts.map(([c, t]) => h('span', { class: c }, t))); s.prompt.classList.toggle('warn', !!s.ask?.warn); s.line.classList.toggle('busy', s.busy && !s.ask); s.line.classList.toggle('wrap', parts.reduce((n, p) => n + p[1].length, 0) > 46);
    this.stop.hidden = !(s.busy && s.shell.onInterrupt); this.ghost(s);
    const w = this.body.clientWidth - 28; if (w > 100) s.io.cols = Math.max(30, Math.floor(w / (this.prefs('size') * 0.602)));
  }
  ghost(s) {
    const v = s.input.value; let g = '';
    if (v.length > 1 && !s.busy && !s.buffer) { const past = [...s.shell.history].reverse().find((l) => l.startsWith(v) && l !== v); g = past ? past.slice(v.length) : ''; }
    s.hint = g; fill(s.ghost, h('i', v), g);
  }
  ask(s, q, o) {
    const cut = q.lastIndexOf('\n') + 1; if (cut) this.write(s, q.slice(0, cut), o.warn ? 'sim' : 'out');
    return new Promise((done) => { s.ask = { label: q.slice(cut), warn: o.warn, done: (v) => { s.ask = null; this.write(s, q.slice(cut) + (v ?? '^C') + '\n', o.warn ? 'sim' : 'out'); s.input.value = ''; this.draw(s); done(v); } }; s.input.value = ''; this.draw(s); this.bottom(); if (s === this.now) this.focus(); });
  }

  key(e, s) {
    const k = e.key, ctrl = e.ctrlKey && !e.altKey && !e.metaKey;
    if (k === 'Enter') { e.preventDefault(); const v = s.input.value; if (s.ask) s.ask.done(v); else if (!s.busy) { s.input.value = ''; this.submit(s, v); } return; }
    if (k === 'Tab' && !e.shiftKey && !this.leaving) { e.preventDefault(); this.tab(); return; }
    if (k === 'Escape') { this.leaving = true; setTimeout(() => { this.leaving = false; }, 2500); return; }
    if (ctrl && k.toLowerCase() === 'c') { if (String(getSelection()) || s.input.selectionStart !== s.input.selectionEnd) return; e.preventDefault(); this.ctrlC(); return; }
    if (ctrl && k.toLowerCase() === 'l') { e.preventDefault(); s.io.clear(); return; }
    if (ctrl && k.toLowerCase() === 'a') { e.preventDefault(); s.input.setSelectionRange(0, 0); return; }
    if (ctrl && k.toLowerCase() === 'e') { e.preventDefault(); s.input.setSelectionRange(1e6, 1e6); return; }
    if (ctrl && k.toLowerCase() === 'u') { e.preventDefault(); s.input.value = s.input.value.slice(s.input.selectionStart); s.input.setSelectionRange(0, 0); this.ghost(s); return; }
    if (s.busy) return;
    if (k === 'ArrowUp' || k === 'ArrowDown') { e.preventDefault(); this.walk(k === 'ArrowUp' ? -1 : 1); return; }
    if ((k === 'ArrowRight' || k === 'End') && s.hint && s.input.selectionStart === s.input.value.length) { e.preventDefault(); s.input.value += s.hint; this.ghost(s); }
  }
  walk(d) {
    const s = this.now, l = s.shell.history; if (s.busy || !l.length) return;
    if (s.at === 0) s.draft = s.input.value;
    s.at = Math.min(0, Math.max(-l.length, s.at + d)); s.input.value = s.at === 0 ? s.draft ?? '' : l[l.length + s.at];
    requestAnimationFrame(() => s.input.setSelectionRange(1e6, 1e6)); this.ghost(s);
  }
  tab() {
    const s = this.now; if (s.busy) return;
    const cur = s.input.selectionStart ?? s.input.value.length, text = s.input.value, { from, options } = complete(s.shell, text.slice(0, cur)); if (!options.length) return;
    const ins = options.length === 1 ? options[0] : commonPrefix(options);
    if (ins.length > cur - from) { s.input.value = text.slice(0, from) + ins + text.slice(cur); s.input.setSelectionRange(from + ins.length, from + ins.length); } else if (options.length > 1) { this.echo(s, text); this.write(s, options.slice(0, 60).map((o) => o.trim()).join('  ') + '\n', 'dim'); }
    this.ghost(s);
  }
  ctrlC() {
    const s = this.now; if (s.ask) { s.ask.done(null); return; }
    if (s.busy) { s.shell.interrupt() || s.shell.child?.interrupt(); return; }
    this.echo(s, s.input.value + '^C'); s.input.value = ''; s.buffer = ''; s.at = 0; this.draw(s); this.bottom(); this.focus();
  }
  async paste(e, s) {
    const text = (e.clipboardData?.getData('text') ?? '').replace(/\r/g, ''); if (!text.includes('\n') || s.busy) return;
    e.preventDefault(); const lines = (s.input.value + text).split('\n'), rest = lines.pop(); s.input.value = '';
    for (const l of lines) await this.submit(s, l); s.input.value = rest; this.ghost(s);
  }
  echo(s, text) { const parts = s.buffer ? [['', s.shell.profile.more]] : s.shell.promptParts; s.out.append(...parts.map(([c, t]) => h('span', { class: c ? 'a-' + c : '' }, t)), h('span.cmd', text), '\n'); }
  /** Types a command for the learner without running it. */
  insert(cmd) { const s = this.now; if (s.busy) return; s.input.value = cmd; this.ghost(s); this.focus(); s.input.setSelectionRange(1e6, 1e6); }
  async submit(s, line) {
    this.echo(s, line); s.at = 0;
    const full = s.buffer ? s.buffer + '\n' + line : line, shell = s.shell; s.buffer = '';
    if (!full.trim()) { this.draw(s); this.bottom(); return; }
    s.busy = true; s.errs = []; shell.safety = this.prefs('safety'); this.draw(s);
    const watch = setInterval(() => { const run = shell.onInterrupt; if (s === this.now) this.stop.hidden = !run; const p = run && this.world.local.procs.find((x) => x.fg && x.port); s.program = p ? `:${p.port}` : null; if (s.shown !== s.program) { s.shown = s.program; this.drawTabs(); } }, 180);
    let r;
    try { r = await shell.run(full); } catch (e) { console.error(e); this.write(s, `The simulator could not run this command (${e.message}).\nThis is a fault in TerminalQuest, not in your command.\n`, 'sim'); r = { code: 1 }; }
    if (r.code && r.code !== 130) for (const n of s.errs) n.classList.add('e');      // tint messages only if the command failed
    clearInterval(watch); s.busy = false; s.program = null; s.status.textContent = '';
    if (r.incomplete) { s.buffer = full; this.coachText(h('span', h('strong', 'The shell is waiting for more. '), r.quote ? `The quote ${r.quote} is still open. Close it, or press Ctrl+C to start again.` : 'Finish the command, or press Ctrl+C to start again.')); }
    if (s.shown) { s.shown = null; } this.drawTabs(); this.draw(s); this.bottom(); if (s === this.now && this.el.contains(document.activeElement)) this.focus();
    if (!r.incomplete && !shell.exited) this.explain(s, full, r.code);
  }

  coachText(...kids) { this.coach.classList.remove('bad'); fill(this.coach, ...kids); }
  /** Teaching text lives here, apart from the simulated output. */
  explain(s, line, code) {
    if (!this.prefs('coach')) { fill(this.coach); return; }
    const entry = this.world.log.at(-1), err = explainError(line, entry?.error, code);
    const chips = (list) => list.length ? h('div.try', list.map((c) => h('button.chip', { title: c.why ?? 'Put this command in the input line', onclick: () => this.insert(c.cmd ?? c) }, c.cmd ?? c))) : null;
    if (err) {
      const lesson = LESSONS.find((l) => l.skills[0] === err.skill) ?? LESSONS.find((l) => l.skills.includes(err.skill)), word = line.trim().split(/\s+/)[0], near = err.near && closest(word, names(s.shell.profile.id));
      this.coach.classList.add('bad'); fill(this.coach, h('div', h('strong', err.title + '. '), rich(err.text), near && [' Did you mean ', h('code', near), '?'], lesson && [' ', h('a', { href: '#lesson-' + lesson.id }, 'Read the lesson')]), chips([...(near ? [line.replace(word, near)] : []), ...(err.tries ?? [])].slice(0, 3)));
      return;
    }
    const w = line.trim().split(/\s+/), ref = byName(w.slice(0, 2).join(' ')) ?? byName(find(s.shell.profile.id, w[0])?.alias ?? w[0]), tips = this.suggestions ? suggest(s.shell) : [];
    if (code === 130) this.coachText(h('div', h('strong', 'Stopped. '), 'Ctrl+C asked the program to end. Its exit code is 130.'), chips(tips));
    else if (ref && !code) this.coachText(h('div', h('strong', ref.n + ': '), ref.d, ' ', h('a', { href: '#cmd-' + slug(ref.n) }, 'More')), chips(tips));
    else fill(this.coach, chips(tips)); this.bottom();
  }
  async copy(btn) { try { await navigator.clipboard.writeText(this.now.out.innerText); btn.style.color = '#8fe0b0'; setTimeout(() => { btn.style.color = ''; }, 900); } catch { this.coachText('Copying was blocked by the browser. Select the text and press Ctrl+Shift+C or Cmd+C.'); } }
}
export const slug = (n) => n.toLowerCase().replace(/\s+/g, '-');
