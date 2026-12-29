// Runs example commands in a throw-away sample project and returns what they print.
import { demoWorld } from '../missions/builder.js';
import { createShell } from '../terminal/engine.js';
import { silentIo } from '../terminal/shell.js';
import { World } from '../core/world.js';
let base = null;
export async function demo(lines, { profile = 'bash', all = true } = {}) {
  base ??= demoWorld().then(({ world, cwd }) => ({ data: world.snapshot(), cwd }));
  const { data, cwd } = await base, world = new World(structuredClone(data)), rows = []; let cur = '';
  const sh = createShell(world, { ...silentIo(), headless: true, cols: 72, write: (t) => { cur += t; }, prompt: async (q) => { cur += q + 'y\n'; return 'y'; } }, { profile, cwd });
  for (const line of lines) { const prompt = sh.promptParts.map((p) => p[1]).join(''); cur = ''; const r = await sh.run(line); rows.push({ prompt: prompt.replace('/projects/', '/…/').replace('\\projects\\', '\\…\\'), cmd: line }); if (cur.trim()) rows.push({ text: cur, err: r.code && r.code !== 1 && !cur.includes('\x1b') }); }
  return rows;
}
