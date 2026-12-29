// Tab completion: commands, paths, Git branches, npm scripts and options.
import { names } from './registry.js';
import { COMMANDS, byName } from '../data/commands.js';
import { Repo } from '../git/repo.js';
import { gitCommands } from '../git/commands.js';
import { npmCommands, findRoot } from '../npm/npm.js';
import { PACKAGES } from '../data/packages.js';
import { join } from '../filesystem/paths.js';

const BRANCH = ['switch', 'checkout', 'merge', 'branch', 'log', 'diff', 'show', 'reset', 'revert', 'cherry-pick', 'push', 'pull'];
/** Returns { from, options }: options replace the text from index `from` to the cursor. */
export function complete(sh, text) {
  const lastOp = Math.max(...['|', ';', '&'].map((c) => text.lastIndexOf(c))) + 1, part = text.slice(lastOp);
  const m = /(?:[^\s"'\\]|\\.|"[^"]*"?|'[^']*'?)*$/.exec(part), word = m[0], from = text.length - word.length, before = part.slice(0, part.length - word.length).trim().split(/\s+/).filter(Boolean);
  const pick = (list) => [...new Set(list)].filter((x) => x.toLowerCase().startsWith(word.toLowerCase()) && x !== word).sort();
  if (!before.length && !/[/\\]/.test(word)) return { from, options: pick(names(sh.profile.id)).map((x) => x + ' ') };
  const [cmd, sub] = before, full = byName(`${cmd} ${sub ?? ''}`.trim()) ?? byName(cmd ?? '');
  if (word.startsWith('-') && full) return { from, options: pick(full.f.map((f) => f[0].split(' ')[0]).filter((f) => f.startsWith('-'))).map((x) => x + ' ') };
  if (cmd === 'git') {
    if (before.length === 1) return { from, options: pick(gitCommands).map((x) => x + ' ') };
    const repo = Repo.find(sh.world, sh.cwd);
    if (repo && BRANCH.includes(sub)) {
      const refs = [...repo.branches(), ...repo.tags(), ...(sub === 'merge' || sub === 'log' || sub === 'diff' ? repo.remoteBranches() : []), ...(['push', 'pull'].includes(sub) && before.length === 2 ? ['origin'] : [])], hits = pick(refs);
      if (hits.length || !['checkout', 'diff', 'log', 'reset'].includes(sub)) return { from, options: hits.map((x) => x + ' ') };
    }
    if (sub === 'remote' && before.length === 2) return { from, options: pick(['add', 'remove', 'set-url', 'get-url', 'rename']).map((x) => x + ' ') };
    if (sub === 'stash' && before.length === 2) return { from, options: pick(['push', 'pop', 'list', 'apply', 'drop', 'show']).map((x) => x + ' ') };
  }
  if (cmd === 'npm') {
    if (before.length === 1) return { from, options: pick([...npmCommands, 'start', 'test']).map((x) => x + ' ') };
    if (sub === 'run') { try { const p = JSON.parse(sh.world.fs.read(join(findRoot(sh.world.fs, sh.cwd), 'package.json'))); return { from, options: pick(Object.keys(p.scripts ?? {})).map((x) => x + ' ') }; } catch { return { from, options: [] }; } }
    if (['install', 'i', 'view', 'uninstall'].includes(sub)) return { from, options: pick(Object.keys(PACKAGES)).map((x) => x + ' ') };
  }
  if (['help', 'man', 'Get-Help'].includes(cmd)) return { from, options: pick(COMMANDS.map((c) => c.n)).map((x) => x + ' ') };
  return paths(sh, word, from, ['cd', 'rmdir', 'Set-Location', 'chdir'].includes(cmd));
}
function paths(sh, word, from, dirsOnly) {
  const sep = sh.windows ? '\\' : '/', quote = /^["']/.exec(word)?.[0] ?? '', raw = word.replace(/["']/g, '').replace(sh.windows ? /$^/ : /\\(.)/g, '$1');
  const cut = Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('\\')) + 1, dir = raw.slice(0, cut), base = raw.slice(cut), fs = sh.view();
  const real = !sh.windows && dir.startsWith('~') ? sh.machine.home + dir.slice(1) : dir;
  let list; try { list = sh.world.fs.list(fs.abs(real || '.')); } catch { return { from, options: [] }; }
  const hit = list.filter((n) => (sh.windows ? n.toLowerCase().startsWith(base.toLowerCase()) : n.startsWith(base)) && (base.startsWith('.') || !n.startsWith('.')));
  return { from, options: hit.map((n) => ({ n, d: sh.world.fs.isDir(join(fs.abs(real || '.'), n)) })).filter((x) => !dirsOnly || x.d).map(({ n, d }) => {
    const s = dir + n, need = /[\s()&']/.test(s), q = quote || (need ? '"' : '');
    return d ? q + s + sep : q + s + q + ' ';
  }) };
}
export const commonPrefix = (list) => { let p = list[0] ?? ''; for (const s of list) while (!s.startsWith(p)) p = p.slice(0, -1); return p; };
