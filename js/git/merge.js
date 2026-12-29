import { diffLines } from './diff.js';
const split = (s) => { if (s === '') return []; const l = s.split('\n'); if (l.at(-1) === '') l.pop(); return l; };

/** Regions of the base that one side changed: base lines [bs, be) became [os, oe). */
function regions(base, side) {
  const out = []; let b = 0, o = 0, cur = null;
  for (const l of diffLines(base, side)) {
    if (l.t === ' ') { if (cur) { out.push(cur); cur = null; } b++; o++; continue; }
    cur ??= { bs: b, be: b, os: o, oe: o };
    if (l.t === '-') cur.be = ++b; else cur.oe = ++o;
  }
  if (cur) out.push(cur);
  return out;
}

/** Three-way merge of text. Returns { text, conflict }. */
export function merge3(baseText, oursText, theirsText, { ours = 'HEAD', theirs = 'theirs' } = {}) {
  if (oursText === theirsText || theirsText === baseText) return { text: oursText, conflict: false };
  if (oursText === baseText) return { text: theirsText, conflict: false };
  const base = split(baseText), A = split(oursText), B = split(theirsText), ra = regions(base, A), rb = regions(base, B);
  const out = []; let at = 0, i = 0, j = 0, da = 0, db = 0, conflict = false;
  while (i < ra.length || j < rb.length) {
    const a = ra[i], b = rb[j];
    if (a && (!b || a.be < b.bs)) { out.push(...base.slice(at, a.bs), ...A.slice(a.os, a.oe)); at = a.be; da = a.oe - a.be; i++; continue; }
    if (b && (!a || b.be < a.bs)) { out.push(...base.slice(at, b.bs), ...B.slice(b.os, b.oe)); at = b.be; db = b.oe - b.be; j++; continue; }
    // the two sides touch the same place: grow one region until neither overlaps
    let s = Math.min(a.bs, b.bs), e = Math.max(a.be, b.be), ai = i, bj = j;
    const a0 = a.os - a.bs, b0 = b.os - b.bs;
    for (let grew = true; grew;) {
      grew = false;
      while (ra[ai] && ra[ai].bs <= e) { e = Math.max(e, ra[ai].be); da = ra[ai].oe - ra[ai].be; ai++; grew = true; }
      while (rb[bj] && rb[bj].bs <= e) { e = Math.max(e, rb[bj].be); db = rb[bj].oe - rb[bj].be; bj++; grew = true; }
    }
    out.push(...base.slice(at, s));
    let x = A.slice(s + a0, e + da), y = B.slice(s + b0, e + db);
    const tail = [];
    while (x.length && y.length && x[0] === y[0]) { out.push(x[0]); x = x.slice(1); y = y.slice(1); }
    while (x.length && y.length && x.at(-1) === y.at(-1)) { tail.unshift(x.at(-1)); x = x.slice(0, -1); y = y.slice(0, -1); }
    if (x.length || y.length) { conflict = true; out.push(`<<<<<<< ${ours}`, ...x, '=======', ...y, `>>>>>>> ${theirs}`); }
    out.push(...tail);
    at = e; i = ai; j = bj;
  }
  out.push(...base.slice(at));
  const end = conflict || oursText.endsWith('\n') || theirsText.endsWith('\n') ? '\n' : '';
  return { text: out.length ? out.join('\n') + end : '', conflict };
}

/** Merges three snapshots. `get` reads a blob, `put` stores one. */
export function mergeTrees(get, put, base, ours, theirs, labels) {
  const files = {}, conflicts = {}, notes = [];
  for (const p of [...new Set([...Object.keys(base), ...Object.keys(ours), ...Object.keys(theirs)])].sort()) {
    const b = base[p], o = ours[p], t = theirs[p], same = (x, y) => x?.h === y?.h && x?.m === y?.m;
    if (same(o, t)) { if (o) files[p] = o; continue; }
    if (same(b, t)) { if (o) files[p] = o; continue; }
    if (same(b, o)) { if (t) files[p] = t; continue; }
    if (!o || !t) {
      conflicts[p] = { b, o, t, kind: o ? 'deleted by them' : 'deleted by us', text: get((o ?? t).h) };
      notes.push(`CONFLICT (modify/delete): ${p} deleted in ${o ? labels.theirs : labels.ours} and modified in ${o ? labels.ours : labels.theirs}.  Version ${o ? labels.ours : labels.theirs} of ${p} left in tree.`);
      continue;
    }
    const m = merge3(b ? get(b.h) : '', get(o.h), get(t.h), labels);
    notes.push(`Auto-merging ${p}`);
    if (m.conflict) { conflicts[p] = { b, o, t, kind: b ? 'both modified' : 'both added', text: m.text }; notes.push(`CONFLICT (${b ? 'content' : 'add/add'}): Merge conflict in ${p}`); } else files[p] = { h: put(m.text), m: o.m };
  }
  return { files, conflicts, notes };
}
