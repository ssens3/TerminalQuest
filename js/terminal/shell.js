import { parse, ParseError } from './parser.js';
import { find, showHelp } from './registry.js';
import { PROFILES } from './profiles.js';
import { color, plain, strip } from './ansi.js';
import { FsView, FsError } from '../filesystem/vfs.js';
import { expandGlob, escapeGlob, hasGlob, unescapeGlob } from '../filesystem/glob.js';
import { toWindows, basename, dirname } from '../filesystem/paths.js';
import { sleep } from '../core/util.js';

const LATER = { if: 'conditions', for: 'loops', while: 'loops', until: 'loops', case: 'conditions', function: 'functions', '[[': 'conditions' };
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined);
export class Interrupt extends Error {}

export const fsReason = (e) => ({
  ENOENT: 'No such file or directory', EEXIST: 'File exists', ENOTDIR: 'Not a directory', EISDIR: 'Is a directory',
  ENOTEMPTY: 'Directory not empty', EACCES: 'Permission denied', EINVAL: 'Invalid argument',
}[e.code] ?? e.message);

/** io without a screen: used by tests and command substitution. */
export const silentIo = () => ({ write() {}, prompt: async () => null, edit: async () => null, clear() {}, status() {}, cols: 80 });

export class Shell {
  constructor(world, io = silentIo(), { profile = 'bash', cwd, safety = false, pace = 0 } = {}) {
    this.world = world; this.io = io; this.safety = safety; this.pace = pace;
    this.machine = world.local; this.user = this.machine.user;
    this.cwd = cwd ?? this.machine.home; this.last = 0; this.ok = true;
    this.history = []; this.vars = {}; this.env = { ...this.machine.env }; this.aliases = {}; this.jobs = [];
    this.setProfile(profile);
  }
  setProfile(id) { this.profile = PROFILES[id]; }
  get windows() { return this.profile.windows; }
  get promptParts() { return this.profile.prompt(this); }
  view(user = this.user) { return new FsView(this.world.fs, { cwd: this.cwd, user, windows: this.windows }); }
  show(path) { return this.windows ? toWindows(path) : path; }

  /** Ctrl+C */
  interrupt() {
    const stop = this.onInterrupt;
    if (!stop) return false;
    this.onInterrupt = null; stop();
    return true;
  }

  /** Runs one entered line. Returns { incomplete } when a quote or pipe is still open. */
  async run(line) {
    if (this.profile.id === 'bash' && /(^|[^\\])!!/.test(line) && this.history.length) {
      line = line.replace('!!', this.history.at(-1)); this.io.write(line + '\n');
    }
    let ast;
    const src = this.profile.id === 'cmd' ? this.#cmdVars(line) : line;
    try { ast = parse(src, this.profile.id); } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      this.history.push(line);
      this.last = 2; this.ok = false;
      const msg = this.profile.id === 'bash' ? `bash: ${e.message}` : this.profile.id === 'cmd' ? `${e.near} was unexpected at this time.` : `ParserError: Unexpected token '${e.near}' in expression or statement.`;
      this.io.write(msg + '\n', 'err');
      this.world.record({ line, code: 2, error: msg, profile: this.profile.id });
      return { code: 2 };
    }
    if (ast.incomplete) return { incomplete: true, quote: ast.quote };
    if (line.trim()) this.history.push(line);
    if (!ast.items.length) return { code: this.last };
    const errors = [];
    const code = await this.exec(ast, src, {
      out: (s) => this.io.write(s, 'out'), err: (s) => { errors.push(strip(s)); this.io.write(s, 'err'); }, tty: this.io.tty ?? true,
    });
    this.world.record({ line, code, error: code ? errors.join('') : '', output: errors.join(''), profile: this.profile.id, cwd: this.cwd });
    return { code };
  }

  async exec(ast, src, std) {
    let skip = false;
    for (const item of ast.items) {
      if (!skip) {
        try { this.last = (await this.#pipeline(item, src, std)) ?? 0; } catch (e) {
          if (!(e instanceof Interrupt)) throw e;
          this.last = 130; this.ok = false;
          return 130;
        }
        this.ok = this.last === 0;
        if (this.exited) return this.last;
      }
      skip = (item.op === '&&' && this.last !== 0) || (item.op === '||' && this.last === 0);
    }
    return this.last;
  }

  async #pipeline(item, src, std) {
    let stdin = std.stdin ?? null, code = 0;
    for (let i = 0; i < item.cmds.length; i++) {
      const isLast = i === item.cmds.length - 1;
      let buf = '';
      const streams = isLast ? { ...std } : { ...std, out: (s) => { buf += s; }, tty: false };
      code = await this.#command(item.cmds[i], src, { ...streams, stdin, bg: std.bg || (item.op === '&' && this.profile.id !== 'cmd' && isLast) });
      stdin = buf;
    }
    return code;
  }

  async #command(cmd, src, std) {
    // redirections first, exactly like a real shell: the target file is emptied before the command starts
    const files = [];
    let { out, err, stdin, tty } = std;
    for (const r of cmd.redirs) {
      if (r.dup) { if (r.fd === 2) { const o = out; err = (s) => o(s); } else { const e = err; out = (s) => e(s); } continue; }
      const [name] = await this.expand(r.target, std);
      const fs = this.view();
      if (r.op === '<') {
        try { stdin = fs.read(name); } catch (e) { std.err(this.#redirError(name, e)); return 1; }
        continue;
      }
      const sink = { name, text: '', append: r.op === '>>', none: ['/dev/null', '$null', '', 'nul', 'NUL'].includes(name) };
      if (!sink.none) {
        try {
          if (!sink.append && fs.isFile(name) && fs.read(name) && !(await this.danger(`> will replace everything in ${name}. Use >> to add to the end instead.`))) return 1;
          if (!sink.append || !fs.exists(name)) fs.write(name, '');
          sink.base = fs.read(name);
        } catch (e) { if (!(e instanceof FsError)) throw e; std.err(this.#redirError(name, e)); return 1; }
      }
      files.push(sink);
      const write = (s) => { sink.text += strip(s); };
      if (r.fd === 'both') { out = write; err = write; tty = false; } else if (r.fd === 2) err = write; else { out = write; tty = false; }
    }
    const code = await this.#invoke(cmd, src, { ...std, out, err, stdin, tty });
    for (const f of files) if (!f.none) { const fs = this.view(); if (f.text || f.append) fs.write(f.name, f.base + f.text); }
    return code;
  }
  #redirError(name, e) {
    if (this.profile.id === 'cmd') return 'The system cannot find the path specified.\n';
    if (this.profile.id === 'ps') return `Out-File: Could not find a part of the path '${this.show(this.view().abs(name))}'.\n`;
    return `bash: ${name}: ${fsReason(e)}\n`;
  }

  async #invoke(cmd, src, std) {
    const id = this.profile.id;
    let words = cmd.words;
    const temp = {};
    if (id === 'bash') {
      while (words.length && words[0].parts[0]?.q === 0 && /^[A-Za-z_]\w*=/.test(words[0].parts[0].s ?? '')) {
        const [w, ...rest] = words, eq = w.parts[0].s.indexOf('=');
        const value = (await this.expand({ parts: [{ s: w.parts[0].s.slice(eq + 1), q: 0 }, ...w.parts.slice(1)] }, std, { single: true }))[0] ?? '';
        temp[w.parts[0].s.slice(0, eq)] = value;
        words = rest;
      }
      if (!words.length) { for (const [k, v] of Object.entries(temp)) (k in this.env ? this.env : this.vars)[k] = v; return 0; }
    }
    if (id === 'ps') {
      const text = src.slice(cmd.start ?? 0, cmd.end), set = /^\$(env:)?(\w+)\s*=\s*([\s\S]*)$/i.exec(text);
      if (set) {
        const value = (await this.expand({ parts: parse('x ' + set[3], 'ps').items[0]?.cmds[0].words.slice(1).flatMap((w, i) => (i ? [{ s: ' ', q: 1 }, ...w.parts] : w.parts)) ?? [] }, std, { single: true }))[0] ?? '';
        (set[1] ? this.env : this.vars)[set[2]] = value;
        return 0;
      }
    }
    if (!words.length) return 0;
    let argv = [];
    for (const w of words) argv.push(...(await this.expand(w, std)));
    if (!argv.length) return 0;
    if (id === 'bash' && !words[0].quoted && own(this.aliases, argv[0]) && !std.noAlias) {
      const a = parse(this.aliases[argv[0]], 'bash').items[0]?.cmds[0];
      if (a) argv = [...(await Promise.all(a.words.map((w) => this.expand(w, std)))).flat(), ...argv.slice(1)];
    }
    if (id === 'cmd') {
      const m = /^(cd|chdir|dir|md|rd)([.\\/].*)$/i.exec(argv[0]);
      if (m) argv.splice(0, 1, m[1], m[2]);
    }
    const saved = { ...this.env };
    Object.assign(this.env, temp);
    try {
      return await this.launch(argv, { ...std, words, raw: src.slice(words[1]?.start ?? cmd.end, cmd.end) });
    } finally { if (Object.keys(temp).length) this.env = saved; }
  }

  /** Finds a command by name and runs it with a context object. */
  async launch(argv, std) {
    const id = this.profile.id, [name, ...args] = argv;
    const ctx = this.context(name, args, std);
    if (id === 'bash' && own(LATER, name)) {
      ctx.err(`TerminalQuest does not simulate shell ${LATER[name]} yet. They arrive with the Bash scripting course.\n`);
      return 2;
    }
    if (id === 'bash' ? name.includes('/') : /[\\/]/.test(name)) return this.#runPath(name, args, ctx, std);
    const cmd = find(id, name);
    if (cmd && (id !== 'bash' || cmd.kind === 'builtin' || this.locate(name))) {
      const asks = id === 'cmd' ? args.includes('/?') : args.includes('--help') || (id === 'ps' && args.includes('-?'));
      if (asks && args[0] !== '--help' + (name === 'git' || name === 'npm' ? '' : ' ') && showHelp(ctx, [name, ...args.filter((a) => !/^(--help|-\?|\/\?)$/.test(a))])) return 0;
      try { return (await cmd.run(ctx)) ?? 0; } catch (e) {
        if (!(e instanceof FsError)) throw e;
        if (e.code === 'EARG') { ctx.err(id === 'bash' ? `${name}: missing operand\n` : id === 'cmd' ? 'The syntax of the command is incorrect.\n' : `${cmd.name}: Cannot bind argument to parameter 'Path' because it is null.\n`); return 1; }
        ctx.err(id === 'bash' ? `${name}: ${e.path}: ${fsReason(e)}\n` : id === 'cmd' ? `${e.code === 'EACCES' ? 'Access is denied.' : 'The system cannot find the file specified.'}\n` : `${cmd.name}: ${e.code === 'EACCES' ? `Access to the path '${this.show(ctx.fs.abs(e.path))}' is denied.` : `Cannot find path '${this.show(ctx.fs.abs(e.path))}' because it does not exist.`}\n`);
        return 1;
      }
    }
    // tools that npm put on this command's PATH, or globally
    const bin = std.binDir && this.world.fs.node(std.binDir + '/' + name) ? std.binDir + '/' + name : own(this.machine.globals, name) ? name : null;
    if (bin && this.runBin) return this.runBin(ctx, name);
    if (id === 'bash') { ctx.err(`${std.sh ? `sh: 1: ${name}: not found` : `bash: ${name}: command not found`}\n`); return 127; }
    if (id === 'cmd' || std.sh) { ctx.err(`'${name}' is not recognized as an internal or external command,\noperable program or batch file.\n`); return std.sh ? 1 : 9009; }
    ctx.err(`${name}: The term '${name}' is not recognized as a name of a cmdlet, function, script file, or executable program.\nCheck the spelling of the name, or if a path was included, verify that the path is correct and try again.\n`);
    return 1;
  }
  /** Bash only finds programs that sit in a PATH directory. */
  locate(name) {
    for (const dir of (this.env.PATH ?? '').split(':')) {
      const p = dir + '/' + name;
      if (dir && this.world.fs.isFile(p)) return p;
    }
    return null;
  }
  async #runPath(name, args, ctx, std) {
    const full = ctx.fs.abs(name), node = this.world.fs.node(full);
    if (!node) {
      if (!this.windows) { ctx.err(`bash: ${name}: No such file or directory\n`); return 127; }
      ctx.err(`${name}: The term '${name}' is not recognized as a name of a cmdlet, function, script file, or executable program.\n`); return 1;
    }
    if (node.t === 'd') { ctx.err(`bash: ${name}: Is a directory\n`); return 126; }
    if (!this.windows && !ctx.fs.can(node, 'x')) { ctx.err(`bash: ${name}: Permission denied\n`); return 126; }
    if (dirname(full) === '/usr/bin') return this.launch([basename(full), ...args], std);
    if (/\/node_modules\/\.bin\/[^/]+$/.test(full) && this.runBin) return this.runBin(this.context(basename(full), args, std), basename(full));
    if (/^#!.*\bnode\b/.test(node.data)) return this.launch(['node', name, ...args], std);
    return this.script(node.data, std, args);
  }
  /** Runs a file of commands in a child shell, so its cd and variables do not leak out. */
  async script(text, std, args = []) {
    const child = new Shell(this.world, this.io, { profile: this.profile.id, cwd: this.cwd, safety: this.safety, pace: this.pace });
    Object.assign(child, { user: this.user, env: { ...this.env }, runBin: this.runBin, args });
    let ast;
    try { ast = parse(text, this.profile.id); } catch (e) { std.err(`bash: ${e.message}\n`); return 2; }
    if (ast.incomplete) { std.err('bash: unexpected end of file\n'); return 2; }
    this.child = child;
    const code = await child.exec(ast, text, std);
    this.child = null;
    return code;
  }

  context(name, args, std) {
    const sh = this, user = std.user ?? this.user;
    const ctx = {
      name, args, shell: sh, world: this.world, machine: this.machine, profile: this.profile.id, win: this.windows,
      fs: this.view(user), user, env: this.env, stdin: std.stdin ?? null, tty: std.tty, bg: std.bg, std,
      words: std.words ?? [], raw: std.raw ?? args.join(' '), c: std.tty ? color : plain, cols: this.io.cols ?? 80,
      out: (s) => { if (s !== '') std.out(s); }, err: (s) => { if (s !== '') std.err(s); },
      show: (p) => sh.show(p), reason: fsReason,
      status: (s) => { if (std.tty) sh.io.status?.(s); },
      /** A pause that makes long jobs feel real. Ctrl+C ends it. */
      wait: async (ms) => {
        if (!sh.pace) return;
        let stop;
        const cancelled = new Promise((_, no) => { stop = () => no(new Interrupt()); });
        sh.onInterrupt = () => { ctx.status(''); sh.io.write('^C\n'); stop(); };
        try { await Promise.race([sleep(ms * sh.pace), cancelled]); } finally { sh.onInterrupt = null; }
      },
      ask: async (q, opt = {}) => {
        const a = await sh.io.prompt(q, opt);
        if (a === null) throw new Interrupt();
        return a;
      },
      edit: (path, text, opt) => sh.io.edit(path, text, opt),
      danger: (msg) => sh.danger(msg),
      glob: (p) => sh.glob(p, ctx.fs),
      /** Keeps a program such as a dev server running until Ctrl+C, or hands it to the background. */
      serve: async (proc, onStop) => {
        const p = sh.world.spawn({ cwd: sh.cwd, user, bg: !!std.bg, fg: !std.bg, ...proc });
        if (std.bg) {
          const n = (sh.jobs.at(-1)?.n ?? 0) + 1;
          sh.jobs.push({ n, pid: p.pid, line: proc.cmd });
          ctx.out(`[${n}] ${p.pid}\n`);
          return 0;
        }
        if (sh.io.headless) return 0;                       // tests leave servers running
        const code = await new Promise((done) => {
          const off = sh.world.events.on('proc', (e) => {
            if (e.op === 'stop' && e.proc.pid === p.pid) { off(); sh.onInterrupt = null; done(143); }
          });
          sh.onInterrupt = () => { off(); sh.io.write('^C\n'); sh.world.kill(p.pid); done(130); };
        });
        if (code === 143) ctx.out('Terminated\n');
        onStop?.(code);
        return code;
      },
      run: (argv, over = {}) => sh.launch(argv, { ...std, raw: undefined, words: [], ...over }),
      runLine: (line, over = {}) => { const ast = parse(line, sh.windows ? 'cmd' : 'bash'); return sh.exec(ast, line, { ...std, ...over }); },
    };
    return ctx;
  }

  async danger(msg) {
    if (!this.safety) return true;
    const a = await this.io.prompt(`Simulator check: ${msg}\nA real shell would not ask. Continue? [y/N] `, { warn: true });
    if (a === null) throw new Interrupt();
    if (/^y(es)?$/i.test(a.trim())) return true;
    this.io.write('Cancelled. Nothing was changed.\n');
    return false;
  }

  // --- expansion ---
  variable(name) {
    if (this.profile.id === 'ps') {
      const n = name.toLowerCase();
      if (n.startsWith('env:')) return this.#envWin(n.slice(4)) ?? '';
      const special = { '?': this.ok ? 'True' : 'False', lastexitcode: this.last, home: toWindows(this.machine.home), pwd: toWindows(this.cwd), null: '', true: 'True', false: 'False' };
      const key = Object.keys(this.vars).find((k) => k.toLowerCase() === n);
      return String(special[n] ?? (key ? this.vars[key] : ''));
    }
    if (name === '?') return String(this.last);
    if (name === '$') return String(4000);
    if (name === '#') return String(this.args?.length ?? 0);
    if (name === '@' || name === '*') return (this.args ?? []).join(' ');
    if (/^\d$/.test(name)) return name === '0' ? 'bash' : this.args?.[name - 1] ?? '';
    if (name === 'PWD') return this.cwd;
    return own(this.vars, name) ?? own(this.env, name) ?? '';
  }
  #envWin(n) {
    const key = Object.keys(this.env).find((k) => k.toLowerCase() === n);
    return { username: this.user, userprofile: toWindows(this.machine.home), home: undefined, path: 'C:\\Program Files\\nodejs\\;C:\\Program Files\\Git\\cmd;C:\\Windows\\System32', computername: this.machine.hostname.toUpperCase(), cd: toWindows(this.cwd), errorlevel: String(this.last) }[n] ?? (key ? this.env[key] : undefined);
  }
  winEnv(n) { return this.#envWin(n.toLowerCase()); }
  #cmdVars(line) { return line.replace(/%([\w()]+)%/g, (all, n) => this.#envWin(n.toLowerCase()) ?? all); }

  async #substitute(src, std) {
    let text = '';
    const ast = parse(src, this.profile.id);
    if (ast.items) await this.exec(ast, src, { ...std, stdin: null, out: (s) => { text += strip(s); }, tty: false });
    return text.replace(/\n+$/, '');
  }

  /** Expands one word to zero or more arguments. */
  async expand(word, std, { single = false } = {}) {
    const id = this.profile.id;
    if (id === 'cmd') return [word.parts.map((p) => p.s).join('')];
    if (id === 'bash' && !single && word.parts.every((p) => p.q === 0 && 's' in p)) {
      const text = word.parts.map((p) => p.s).join(''), alt = braces(text);
      if (alt.length > 1) return (await Promise.all(alt.map((s) => this.expand({ parts: [{ s, q: 0 }] }, std)))).flat();
    }
    const fields = [];
    let cur = null;
    const add = (text, quoted) => { cur ??= { text: '', glob: '' }; cur.text += text; cur.glob += quoted ? escapeGlob(text) : text; };
    const varRe = id === 'ps' ? /\$(?:\{(env:\w+|\w+)\}|(env:\w+|[A-Za-z_]\w*|\?))/gi : /\$(?:\{(\w+)(?::-([^}]*))?\}|(\w+|[?$#@*]))/g;
    for (const [i, p] of word.parts.entries()) {
      if (p.q === 1) { add(p.s, true); continue; }
      let pieces;
      if ('cmd' in p) pieces = [{ v: await this.#substitute(p.cmd, std) }];
      else {
        pieces = []; let last = 0, s = p.s;
        if (i === 0 && p.q === 0 && /^~(?=$|[/\\])/.test(s)) { pieces.push({ s: this.show(this.machine.home) }); s = s.slice(1); }
        for (const m of s.matchAll(varRe)) {
          if (m.index > last) pieces.push({ s: s.slice(last, m.index) });
          pieces.push({ v: id === 'ps' ? this.variable(m[1] ?? m[2]) : this.variable(m[1] ?? m[3]) || (m[2] ?? '') });
          last = m.index + m[0].length;
        }
        if (last < s.length || !pieces.length) pieces.push({ s: s.slice(last) });
      }
      for (const piece of pieces) {
        if ('s' in piece) { if (piece.s || p.q) add(piece.s, p.q === 2); continue; }
        if (p.q === 2 || single || id === 'ps') { if (piece.v || p.q) add(piece.v, true); continue; }
        const bits = piece.v.split(/\s+/);
        bits.forEach((b, n) => { if (n > 0 && cur) { fields.push(cur); cur = null; } if (b) add(b, false); });
      }
    }
    if (cur) fields.push(cur);
    if (id !== 'bash' || single) return fields.map((f) => f.text);
    return fields.flatMap((f) => {
      if (!hasGlob(f.glob)) return [f.text];
      const hits = this.glob(f.glob);
      return hits.length ? hits : [f.text];
    });
  }
  glob(pattern, fs = this.view()) {
    if (this.windows) { if (!/[*?]/.test(pattern)) return [pattern]; pattern = pattern.replace(/\\/g, '/'); } else if (!hasGlob(pattern)) return [unescapeGlob(pattern)];
    return expandGlob(pattern, (dir) => {
      if (!fs.isDir(dir)) return [];
      try { return fs.list(dir).map((name) => ({ name, dir: fs.isDir(dir + '/' + name) })); } catch { return []; }
    }, { ci: this.windows });
  }
}

function braces(s) {
  const m = /^(.*?)\{([^{}]*)\}(.*)$/s.exec(s);
  if (!m || m[1].endsWith('$')) return [s];
  const range = /^(-?\d+)\.\.(-?\d+)$/.exec(m[2]);
  let opts;
  if (range) { const [a, b] = [+range[1], +range[2]], d = a <= b ? 1 : -1; opts = Array.from({ length: Math.min(Math.abs(b - a) + 1, 200) }, (_, i) => a + i * d); }
  else if (m[2].includes(',')) opts = m[2].split(',');
  else return [s];
  return opts.flatMap((o) => braces(m[1] + o + m[3]));
}
