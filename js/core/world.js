import { Emitter } from './events.js';
import { clone } from './util.js';
import { Vfs, makeDir, makeFile } from '../filesystem/vfs.js';
import { SITES } from '../data/network.js';

export const HOME = '/home/learner';
const sys = (kids = {}, over = {}) => makeDir({ own: 'root', grp: 'root', kids, ...over });
const program = (name) => [name, makeFile(`(program: ${name})\n`, { own: 'root', grp: 'root', mode: 0o755 })];
const PROGRAMS = ['ls', 'mkdir', 'touch', 'cat', 'rm', 'rmdir', 'cp', 'mv', 'tree', 'whoami', 'date', 'find', 'grep', 'head', 'tail',
  'sort', 'uniq', 'wc', 'which', 'man', 'less', 'nano', 'env', 'curl', 'ping', 'ip', 'ifconfig', 'ps', 'chmod', 'sudo', 'zip', 'unzip', 'git',
  'node', 'npm', 'npx', 'code', 'clear', 'lsof', 'ss', 'netstat', 'uname', 'hostname', 'id', 'sleep', 'bash', 'sh', 'file', 'stat', 'diff', 'tee', 'cut'];

function freshMachine(now) {
  const root = sys({
    bin: sys({}, { os: 'nix' }),
    etc: sys({
      hostname: makeFile('questbox\n', { own: 'root', grp: 'root' }),
      hosts: makeFile('127.0.0.1\tlocalhost\n127.0.1.1\tquestbox\n::1\tlocalhost\n', { own: 'root', grp: 'root' }),
      shadow: makeFile('root:*:20000:0:99999:7:::\n', { own: 'root', grp: 'root', mode: 0o600 }),
    }, { os: 'nix' }),
    home: sys({
      learner: makeDir({
        kids: {
          Desktop: makeDir(), Documents: makeDir(), Downloads: makeDir(), projects: makeDir(),
          '.bashrc': makeFile('# Bash reads this file each time a new interactive shell starts.\nexport EDITOR=nano\n'),
          '.gitconfig': makeFile('[user]\n\tname = Sam Learner\n\temail = sam@example.com\n[init]\n\tdefaultBranch = main\n[pull]\n\trebase = false\n'),
        },
      }),
    }),
    tmp: sys({}, { mode: 0o777, os: 'nix' }),
    usr: sys({ bin: sys(Object.fromEntries(PROGRAMS.map(program))), local: sys({ bin: sys() }) }, { os: 'nix' }),
    var: sys({ log: sys({ syslog: makeFile('questbox systemd[1]: Started Daily apt download activities.\n', { own: 'root', grp: 'root' }) }) }, { os: 'nix' }),
    'Program Files': sys({ nodejs: sys(), Git: sys() }, { os: 'win' }),
    Windows: sys({ System32: sys() }, { os: 'win' }),
  });
  const stamp = (n) => { n.mt = now; if (n.t === 'd') Object.values(n.kids).forEach(stamp); };
  stamp(root);
  return {
    hostname: 'questbox', user: 'learner', home: HOME, node: '22.14.0', npm: '10.9.2',
    fs: root, nextPid: 4100, globals: {},
    procs: [
      { pid: 1, name: 'systemd', cmd: '/sbin/init', user: 'root', start: now },
      { pid: 612, name: 'cron', cmd: '/usr/sbin/cron -f', user: 'root', start: now },
    ],
    env: { HOME, USER: 'learner', PATH: '/usr/local/bin:/usr/bin:/bin', SHELL: '/bin/bash', LANG: 'en_US.UTF-8', EDITOR: 'nano' },
  };
}

/** The single shared state. Everything the engines know lives in `data`, which is plain JSON. */
export class World {
  constructor(data, { clock = Date.now } = {}) {
    this.events = new Emitter();
    this.clock = clock;
    this.data = data ?? {
      v: 1, offset: 0, log: [],
      machines: { local: freshMachine(clock()) },
      hub: { user: 'sam-learner', auth: 'ok', repos: {} },
      net: { online: true, hosts: clone(SITES) },
      registry: { up: true },
    };
    this.fs = new Vfs(this.local.fs, { emit: (type, d) => this.events.emit(type, d), now: () => this.now() });
  }
  get local() { return this.data.machines.local; }
  get hub() { return this.data.hub; }
  get net() { return this.data.net; }
  get log() { return this.data.log; }
  now() { return this.clock() + this.data.offset; }
  emit(type, d) { this.events.emit(type, d); }

  record(entry) {
    this.log.push({ t: this.now(), ...entry });
    if (this.log.length > 400) this.log.splice(0, this.log.length - 400);
    this.emit('command', entry);
  }

  // --- processes and ports: one record is shared by npm run dev, curl, lsof and kill ---
  spawn(p) {
    const m = this.local, proc = { pid: (m.nextPid += 1 + (m.nextPid % 7)), user: m.user, start: this.now(), ...p };
    m.procs.push(proc);
    this.emit('proc', { op: 'start', proc });
    return proc;
  }
  kill(pid) {
    const m = this.local, i = m.procs.findIndex((p) => p.pid === pid);
    if (i < 0) return false;
    const [proc] = m.procs.splice(i, 1);
    this.emit('proc', { op: 'stop', proc });
    return true;
  }
  onPort(port) { return this.local.procs.find((p) => p.port === port); }

  /** Saved worlds drop foreground programs: nothing is attached to them after a reload. */
  snapshot() {
    const copy = clone(this.data);
    copy.machines.local.procs = copy.machines.local.procs.filter((p) => !p.fg);
    return copy;
  }
}
