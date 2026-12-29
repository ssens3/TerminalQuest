import { World } from '../js/core/world.js';
import { createShell } from '../js/terminal/engine.js';
import { strip } from '../js/terminal/ansi.js';

/** A simulated computer without a screen. `answers` are typed into prompts, `edits` replace text in the editor. */
export function machine({ profile = 'bash', clock, answers = [], edits = [], safety = false, world, tty = true } = {}) {
  const w = world ?? new World(null, clock ? { clock } : {}), log = { out: '', err: '' };
  const io = {
    headless: true, tty, cols: 80, clear() {}, status() {},
    write: (s, k) => { log[k === 'err' ? 'err' : 'out'] += strip(s); },
    prompt: async (q) => { log.out += q; return answers.length ? answers.shift() : 'y'; },
    edit: async (_, text) => { const e = edits.shift(); return typeof e === 'function' ? e(text) : e ?? null; },
  };
  const sh = createShell(w, io, { profile, safety });
  const run = async (line) => { log.out = ''; log.err = ''; const r = await sh.run(line); return { code: r.code, out: log.out, err: log.err, all: log.out + log.err, incomplete: r.incomplete }; };
  return { w, sh, run, all: async (lines) => { let r; for (const l of lines) r = await run(l); return r; } };
}
