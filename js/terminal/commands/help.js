// help, man and --help. The text comes from the command reference, so there is one source of truth.
import { define, find, names, setHelp } from '../registry.js';
import { COMMANDS, CATEGORIES, byName } from '../../data/commands.js';

const page = (c, bold) => [
  `${bold('NAME')}\n    ${c.n} - ${c.d}`, `${bold('SYNOPSIS')}\n    ${c.syn}`, `${bold('WHY')}\n    ${c.why}`,
  c.f.length && `${bold('OPTIONS')}\n${c.f.map(([k, v]) => `    ${k.padEnd(18)} ${v}`).join('\n')}`,
  c.ex.length && `${bold('EXAMPLES')}\n${c.ex.map(([k, v]) => `    ${k.padEnd(36)} ${v}`).join('\n')}`,
].filter(Boolean).join('\n\n') + '\n';
const lookup = (ctx, words) => { const sub = words.slice(0, 2).join(' '), hit = byName(sub) ?? byName(words[0] ?? ''); if (hit) return hit; const c = find(ctx.profile, words[0] ?? ''); return c?.alias ? byName(c.alias) : null; };

function help(ctx) {
  const words = ctx.args.filter((a) => !a.startsWith('-') && !a.startsWith('/'));
  if (words.length) { const c = lookup(ctx, words); if (!c) { ctx.err(ctx.name === 'man' ? `No manual entry for ${words[0]}\n` : `No help for ${words[0]}. Type help for the full list.\n`); return 1; } ctx.out(page(c, ctx.c.bold)); return 0; }
  if (ctx.name === 'man') { ctx.err('What manual page do you want?\nFor example, try \'man ls\'.\n'); return 1; }
  const have = new Set(names(ctx.profile).map((n) => n.toLowerCase()));
  for (const [id, title] of Object.entries(CATEGORIES)) {
    const list = COMMANDS.filter((c) => c.cat === id && c.sh.includes(ctx.profile) && have.has(c.n.split(' ')[0].toLowerCase())).map((c) => c.n);
    if (!list.length) continue;
    let row = '    '; const rows = [];
    for (const n of list) { if (row.length + n.length + 2 > Math.min(ctx.cols, 90)) { rows.push(row); row = '    '; } row += n + '  '; }
    ctx.out(`${ctx.c.bold(title)}\n${[...rows, row].map((r) => r.trimEnd()).join('\n')}\n`);
  }
  ctx.out(`\nType ${ctx.c.cyan('help <command>')} for one command, such as ${ctx.c.cyan('help cd')}.\n`);
}
define(['bash'], 'help', help, { kind: 'builtin' });
define(['bash'], 'man', help);
define(['cmd'], 'help', help, { kind: 'builtin' });
define(['ps'], ['Get-Help', 'help', 'man'], help, { kind: 'cmdlet' });
setHelp((ctx, words) => { const c = lookup(ctx, words); if (!c) return false; ctx.out(page(c, ctx.c.bold)); return true; });
