// Line-based differences (Myers' algorithm) and patch hunks, as shown by git diff and diff -u.
const OPEN = '\0';                          // marks a last line without a line break
const splitLines = (s) => { if (s === '') return []; const l = s.split('\n'); if (l.at(-1) === '') l.pop(); else l[l.length - 1] += OPEN; return l; };

/** Returns [{ t: ' ' | '-' | '+', a, b, s }] */
export function diffLines(aText, bText) {
  const a = typeof aText === 'string' ? splitLines(aText) : aText, b = typeof bText === 'string' ? splitLines(bText) : bText;
  let start = 0, ea = a.length, eb = b.length;
  while (start < ea && start < eb && a[start] === b[start]) start++;
  while (ea > start && eb > start && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const A = a.slice(start, ea), B = b.slice(start, eb), n = A.length, m = B.length, max = n + m, trace = [];
  let v = new Map([[1, 0]]), done = max === 0;
  for (let d = 0; d <= max && !done; d++) {
    trace.push(new Map(v));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1)) ? v.get(k + 1) : v.get(k - 1) + 1, y = x - k;
      while (x < n && y < m && A[x] === B[y]) { x++; y++; }
      v.set(k, x);
      if (x >= n && y >= m) { done = true; break; }
    }
  }
  const mid = [];
  let x = n, y = m;
  for (let d = trace.length - 1; d >= 0 && (x > 0 || y > 0); d--) {
    const t = trace[d], k = x - y, pk = k === -d || (k !== d && (t.get(k - 1) ?? -1) < (t.get(k + 1) ?? -1)) ? k + 1 : k - 1;
    const px = d === 0 ? 0 : t.get(pk), py = d === 0 ? 0 : px - pk;
    while (x > px && y > py) { x--; y--; mid.unshift({ t: ' ', s: A[x] }); }
    if (d > 0) { if (x === px) { y--; mid.unshift({ t: '+', s: B[y] }); } else { x--; mid.unshift({ t: '-', s: A[x] }); } }
  }
  const all = [...a.slice(0, start).map((s) => ({ t: ' ', s })), ...mid, ...a.slice(ea).map((s) => ({ t: ' ', s }))];
  let i = 0, j = 0;
  for (const l of all) { if (l.t !== '+') l.a = ++i; if (l.t !== '-') l.b = ++j; }
  return all;
}

export function diffHunks(aText, bText, context = 3) {
  const all = diffLines(aText, bText), hunks = [];
  let i = 0;
  while (i < all.length) {
    while (i < all.length && all[i].t === ' ') i++;
    if (i >= all.length) break;
    const from = Math.max(0, i - context);
    let to = i, gap = 0;
    for (let j = i; j < all.length && gap <= context * 2; j++) { if (all[j].t === ' ') gap++; else { gap = 0; to = j; } }
    const part = all.slice(from, Math.min(all.length, to + context + 1));
    const as = part.filter((l) => l.t !== '+'), bs = part.filter((l) => l.t !== '-');
    const before = all.slice(0, from), na = before.filter((l) => l.t !== '+').length, nb = before.filter((l) => l.t !== '-').length;
    const range = (n, c) => (c === 0 ? `${n},0` : c === 1 ? `${n + 1}` : `${n + 1},${c}`);
    const out = [];
    for (const l of part) { const open = l.s.endsWith(OPEN); out.push(l.t + (open ? l.s.slice(0, -1) : l.s)); if (open) out.push('\\ No newline at end of file'); }
    hunks.push({ header: `@@ -${range(na, as.length)} +${range(nb, bs.length)} @@`, lines: out, add: part.filter((l) => l.t === '+').length, del: part.filter((l) => l.t === '-').length });
    i = to + 1;
  }
  return hunks;
}
export function countChanges(a, b) {
  let add = 0, del = 0;
  for (const l of diffLines(a, b)) { if (l.t === '+') add++; if (l.t === '-') del++; }
  return { add, del };
}
