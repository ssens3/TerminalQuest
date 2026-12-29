// Turns a typed line into pipelines. Quoting and separators follow the chosen shell.
//
// Result: { items: [{ cmds: [{ words, redirs }], op }] }   op is what follows the pipeline: && || ; & or null
// A word is a list of parts: { s, q } where q is 0 (bare), 1 (literal) or 2 (double quoted), or { cmd, q } for $(…).

const RULES = {
  bash: { escape: '\\', single: true, ops: ['&&', '||', ';', '|', '&', '\n'], comment: true },
  ps: { escape: '`', single: true, ops: ['&&', '||', ';', '|', '&', '\n'], comment: true },
  cmd: { escape: '^', single: false, ops: ['&&', '||', '|', '&', '\n'], comment: false },
};

export class ParseError extends Error {
  constructor(message, near) { super(message); this.near = near; }
}

function matchParen(src, i) {           // src[i] is the character after "$("
  let depth = 1, q = null;
  for (; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return -1;
}

export function tokenize(src, profile = 'bash') {
  const rule = RULES[profile], tokens = [];
  let i = 0, word = null;
  const part = (s, q) => {
    word ??= { type: 'word', parts: [], start: i };
    const last = word.parts.at(-1);
    if (last && last.q === q && 's' in last && q !== 1) last.s += s;
    else word.parts.push({ s, q });
  };
  const end = () => { if (word) { word.end = i; word.raw = src.slice(word.start, i); tokens.push(word); word = null; } };

  while (i < src.length) {
    const c = src[i];
    if (c === rule.escape && !(profile === 'ps' && src[i + 1] === undefined)) {
      if (src[i + 1] === undefined) return { tokens, incomplete: true };
      if (src[i + 1] === '\n') { i += 2; continue; }
      const start = i; const ch = src[i + 1];
      part(profile === 'ps' ? ({ n: '\n', t: '\t' }[ch] ?? ch) : ch, 1);
      if (word.start === i) word.start = start;
      i += 2; continue;
    }
    if (c === "'" && rule.single) {
      word ??= { type: 'word', parts: [], start: i };
      let s = '', j = i + 1;
      for (; ; j++) {
        if (j >= src.length) return { tokens, incomplete: true, quote: "'" };
        if (src[j] === "'") { if (profile === 'ps' && src[j + 1] === "'") { s += "'"; j++; continue; } break; }
        s += src[j];
      }
      word.parts.push({ s, q: 1 });
      i = j + 1; continue;
    }
    if (c === '"') {
      word ??= { type: 'word', parts: [], start: i };
      word.quoted = true;
      let s = '', j = i + 1;
      const push = () => { if (s) word.parts.push({ s, q: 2 }); s = ''; };
      for (; ; j++) {
        if (j >= src.length) {
          if (profile === 'cmd') break;
          return { tokens, incomplete: true, quote: '"' };
        }
        const d = src[j];
        if (d === '"') break;
        if (profile !== 'cmd' && d === rule.escape && src[j + 1] !== undefined && (profile === 'ps' || '$`"\\\n'.includes(src[j + 1]))) {
          push();
          const e = src[++j];
          word.parts.push({ s: profile === 'ps' ? ({ n: '\n', t: '\t' }[e] ?? e) : e === '\n' ? '' : e, q: 1 });
          continue;
        }
        if (profile !== 'cmd' && d === '$' && src[j + 1] === '(') {
          const close = matchParen(src, j + 2);
          if (close < 0) return { tokens, incomplete: true };
          push();
          word.parts.push({ cmd: src.slice(j + 2, close), q: 2 });
          j = close; continue;
        }
        s += d;
      }
      push();
      if (!word.parts.length) word.parts.push({ s: '', q: 1 });
      i = Math.min(j + 1, src.length); continue;
    }
    if (c === '$' && src[i + 1] === '(' && profile !== 'cmd') {
      const close = matchParen(src, i + 2);
      if (close < 0) return { tokens, incomplete: true };
      word ??= { type: 'word', parts: [], start: i };
      word.parts.push({ cmd: src.slice(i + 2, close), q: 0 });
      i = close + 1; continue;
    }
    if (c === '`' && profile === 'bash') {
      const close = src.indexOf('`', i + 1);
      if (close < 0) return { tokens, incomplete: true };
      word ??= { type: 'word', parts: [], start: i };
      word.parts.push({ cmd: src.slice(i + 1, close), q: 0 });
      i = close + 1; continue;
    }
    if (c === '#' && rule.comment && !word) { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { end(); i++; continue; }

    const redir = /^(?:([12])?(>>|>)(&[12])?|(&)(>>|>)|(<))/.exec(src.slice(i));
    if (redir && !(word && redir[1])) {
      end();
      tokens.push({ type: 'redir', fd: redir[4] ? 'both' : redir[6] ? 0 : +(redir[1] ?? 1), op: redir[2] ?? redir[5] ?? '<', dup: redir[3] ? +redir[3][1] : null, start: i });
      i += redir[0].length; continue;
    }
    if (profile === 'ps' && c === '&' && src[i + 1] !== '&' && !tokens.some((t) => t.type === 'word') && !word) { i++; continue; }  // call operator
    const op = rule.ops.find((o) => src.startsWith(o, i));
    if (op) { end(); tokens.push({ type: 'op', v: op, start: i }); i += op.length; continue; }
    if ((c === '(' || c === ')') && profile === 'bash') throw new ParseError(`syntax error near unexpected token \`${c}'`, c);
    part(c, 0);
    i++;
  }
  end();
  return { tokens };
}

export function parse(src, profile = 'bash') {
  const t = tokenize(src, profile);
  if (t.incomplete) return { incomplete: true, quote: t.quote };
  const items = [];
  let cmds = [], cmd = { words: [], redirs: [] };
  const unexpected = (tok) => { throw new ParseError(`syntax error near unexpected token \`${tok === '\n' ? 'newline' : tok}'`, tok); };
  const empty = () => !cmd.words.length && !cmd.redirs.length;
  for (let i = 0; i < t.tokens.length; i++) {
    const tok = t.tokens[i];
    if (tok.type === 'word') {
      if (profile === 'ps' && cmd.words.length > 1 && /,$/.test(cmd.words.at(-1).raw)) {     // a, b, c is one array
        cmd.words.at(-1).parts.push(...tok.parts); cmd.words.at(-1).raw += tok.raw;
      } else cmd.words.push(tok);
      cmd.start ??= tok.start; cmd.end = tok.end;
      continue;
    }
    if (tok.type === 'redir') {
      cmd.start ??= tok.start;
      if (tok.dup) { cmd.redirs.push({ fd: tok.fd, dup: tok.dup }); continue; }
      const target = t.tokens[++i];
      if (target?.type !== 'word') unexpected(target?.v ?? '\n');
      cmd.redirs.push({ fd: tok.fd, op: tok.op, target });
      continue;
    }
    if (tok.v === '\n' && empty() && !cmds.length) continue;
    if (tok.v === '\n' && empty()) continue;                            // a | <newline> continues
    if (empty()) unexpected(tok.v);
    cmds.push(cmd); cmd = { words: [], redirs: [] };
    if (tok.v === '|') continue;
    items.push({ cmds, op: tok.v === '\n' ? ';' : tok.v }); cmds = [];
  }
  if (!empty()) { cmds.push(cmd); items.push({ cmds, op: null }); } else if (cmds.length) return { incomplete: true };
  else if (['&&', '||'].includes(items.at(-1)?.op)) return { incomplete: true };
  return { items };
}
