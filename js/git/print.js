// Text output shared by git commands: patches, statistics, log entries and the branch graph.
import { diffHunks, countChanges, diffLines } from './diff.js';
import { Repo } from './repo.js';
import { DAYS, MONTHS, two } from '../core/util.js';

const s7 = (h) => (h ? h.slice(0, 7) : '0000000');
export function gitDate(c) {
  const off = (c.tz[0] === '-' ? -1 : 1) * (+c.tz.slice(1, 3) * 60 + +c.tz.slice(3)), d = new Date(c.at + off * 60000);
  return `${DAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())} ${d.getUTCFullYear()} ${c.tz}`;
}
export function ago(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), u = [[86400 * 365, 'year'], [86400 * 30, 'month'], [86400 * 7, 'week'], [86400, 'day'], [3600, 'hour'], [60, 'minute'], [1, 'second']];
  for (const [n, w] of u) if (s >= n * (w === 'second' ? 1 : 1)) { const v = Math.floor(s / n); return `${v} ${w}${v === 1 ? '' : 's'} ago`; }
  return '0 seconds ago';
}
/** list: [{ p, k, from, to, old }] → coloured patch text. `read(entry)` returns a side's text. */
export function patch(list, read, c) {
  let out = '';
  for (const f of list) {
    const a = f.from ? read(f.from) : '', b = f.to ? read(f.to) : '', old = f.old ?? f.p;
    let head = `diff --git a/${old} b/${f.p}\n`;
    if (f.k === 'A') head += `new file mode ${f.to.m}\n`; if (f.k === 'D') head += `deleted file mode ${f.from.m}\n`;
    if (f.k === 'R') head += `similarity index 100%\nrename from ${old}\nrename to ${f.p}\n`;
    if (f.k === 'M' && f.from.m !== f.to.m) head += `old mode ${f.from.m}\nnew mode ${f.to.m}\n`;
    const same = f.from && f.to && f.from.h === f.to.h;
    if (!same) head += `index ${s7(f.from?.h)}..${s7(f.to?.h)}${f.from && f.to && f.from.m === f.to.m ? ' ' + f.to.m : ''}\n`;
    const hunks = same ? [] : diffHunks(a, b), al = a.split('\n');
    if (hunks.length) head += `--- ${f.from ? 'a/' + old : '/dev/null'}\n+++ ${f.to ? 'b/' + f.p : '/dev/null'}\n`;
    out += head.replace(/\n$/, '').split('\n').map((l) => c.bold(l)).join('\n') + '\n';
    for (const h of hunks) {
      const start = +/^@@ -(\d+)/.exec(h.header)[1]; let ctx = '';
      for (let i = start - 2; i >= 0; i--) if (/^[A-Za-z_$]/.test(al[i] ?? '')) { ctx = ' ' + al[i].slice(0, 80).trimEnd(); break; }
      out += c.cyan(h.header) + ctx + '\n' + h.lines.map((l) => (l[0] === '+' ? c.green(l) : l[0] === '-' ? c.red(l) : l) + '\n').join('');
    }
  }
  return out;
}
const summary = (n, add, del) => ` ${n} file${n === 1 ? '' : 's'} changed${add || !del ? `, ${add} insertion${add === 1 ? '' : 's'}(+)` : ''}${del || !add ? `, ${del} deletion${del === 1 ? '' : 's'}(-)` : ''}\n`;
export function stat(list, read, c, { totalsOnly = false, modes = false } = {}) {
  if (!list.length) return '';
  const rows = list.map((f) => ({ ...f, ...countChanges(f.from ? read(f.from) : '', f.to ? read(f.to) : ''), name: f.old ? `${f.old} => ${f.p}` : f.p }));
  const add = rows.reduce((n, r) => n + r.add, 0), del = rows.reduce((n, r) => n + r.del, 0), w = Math.max(...rows.map((r) => r.name.length)), nw = Math.max(...rows.map((r) => String(r.add + r.del).length));
  let out = '';
  const max = Math.max(...rows.map((r) => r.add + r.del)), room = Math.max(10, 80 - w - nw - 6), scale = (n) => (max <= room || !n ? n : Math.max(1, Math.round((n * room) / max)));
  if (!totalsOnly) out += rows.map((r) => ` ${r.name.padEnd(w)} | ${String(r.add + r.del).padStart(nw)}${r.add + r.del ? ' ' : ''}${c.green('+'.repeat(scale(r.add)))}${c.red('-'.repeat(scale(r.del)))}\n`).join('');
  const zero = !add && !del;
  out += zero ? ` ${rows.length} file${rows.length === 1 ? '' : 's'} changed, 0 insertions(+), 0 deletions(-)\n` : summary(rows.length, add, del);
  if (modes) for (const f of list) out += f.k === 'A' ? ` create mode ${f.to.m} ${f.p}\n` : f.k === 'D' ? ` delete mode ${f.from.m} ${f.p}\n` : f.k === 'R' ? ` rename ${f.old} => ${f.p} (100%)\n` : f.from.m !== f.to.m ? ` mode change ${f.from.m} => ${f.to.m} ${f.p}\n` : '';
  return out;
}
export const changesOf = (repo, h) => { const c = repo.commit(h); return Repo.renames(Repo.compare(repo.commit(c.parents[0])?.tree ?? {}, c.tree)); };

/** (HEAD -> main, tag: v1, origin/main) */
export function decorate(repo, h, c) {
  const names = [], { refs, head } = repo.s, at = Object.keys(refs).filter((r) => refs[r] === h);
  if (repo.head === h) names.push(head.ref ? c.brightCyan('HEAD -> ') + c.green(repo.branch) : c.brightCyan('HEAD'));
  for (const r of at) if (r.startsWith('refs/tags/')) names.push(c.yellow('tag: ' + r.slice(10)));
  for (const r of at) if (r.startsWith('refs/remotes/')) { names.push(c.red(r.slice(13))); if (r === `refs/remotes/origin/${repo.s.originHead}`) names.push(c.red('origin/HEAD')); }
  for (const r of at) if (r.startsWith('refs/heads/') && !(head.ref === r && repo.head === h)) names.push(c.green(r.slice(11)));
  return names.length ? c.yellow(' (') + names.join(c.yellow(', ')) + c.yellow(')') : '';
}
export function logEntry(repo, h, c, { oneline, showRefs }) {
  const k = repo.commit(h), d = showRefs ? decorate(repo, h, c) : '';
  if (oneline) return [`${c.yellow(repo.short(h))}${d} ${k.msg.split('\n')[0]}`];
  const out = [c.yellow(`commit ${h}`) + d];
  if (k.parents.length > 1) out.push('Merge: ' + k.parents.map((p) => p.slice(0, 7)).join(' '));
  out.push(`Author: ${k.name} <${k.email}>`, `Date:   ${gitDate(k)}`, '', ...k.msg.split('\n').map((l) => (l ? '    ' + l : '    ')));
  return out;
}
/** Draws lanes beside the log, one lane per line of history. */
export function graph(repo, list, text, c) {
  let lanes = []; const out = [];
  list.forEach((h, n) => {
    const k = repo.commit(h), parents = k.parents.filter((p) => list.includes(p));
    let at = lanes.indexOf(h); if (at < 0) { at = lanes.length; lanes.push(h); }
    // lanes that also lead here close first
    for (let j = lanes.lastIndexOf(h); j > at; j = lanes.lastIndexOf(h)) { out.push(lanes.map((_, i) => (i < j ? '|' + (i === j - 1 ? '/' : ' ') : i === j ? ' ' : '/ ')).join('').trimEnd()); lanes.splice(j, 1); }
    const rows = text(h), bar = () => lanes.map(() => '|').join(' ');
    const opens = parents.length > 1 && parents.slice(1).some((p) => !lanes.includes(p));
    out.push(lanes.map((_, i) => (i === at ? '*' : '|')).join(' ') + (opens ? '   ' : ' ') + rows[0]);
    if (parents.length > 1) {
      const rest = parents.slice(1).filter((p) => !lanes.includes(p));
      out.push(lanes.map((_, i) => (i <= at ? '|' : '\\')).join(' ') + (rest.length ? '\\' : '') + (rows[1] !== undefined ? '  ' + rows[1] : ''));
      if (rows[1] !== undefined) rows.splice(1, 1);
      lanes.splice(at, 1, parents[0], ...rest);
    } else if (parents.length) lanes[at] = parents[0]; else lanes.splice(at, 1);
    for (const r of rows.slice(1)) out.push((bar() + '  ' + r).trimEnd());
    if (rows.length > 1 && n < list.length - 1) out.push(bar());
  });
  return out.map((l) => l.replace(/^[|*\\/ ]+/, (m) => m.replace(/[|\\/]/g, (x) => c.red(x))) + '\n').join('');
}
