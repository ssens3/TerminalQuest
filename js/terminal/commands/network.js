// curl, ping and the tools that list addresses and ports. They read the simulated network and process table.
import { define } from '../registry.js';
import { parseArgs, byteLength } from '../../core/util.js';
import { table } from './format.js';
import { respond } from '../../npm/server.js';

const ALL = ['bash', 'ps', 'cmd'], B = ['bash'], W = ['ps', 'cmd'];
const REASONS = { 200: 'OK', 201: 'Created', 301: 'Moved Permanently', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 500: 'Internal Server Error' };
const LOCAL = ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'];

/** One HTTP request against the simulation: { error } or { status, type, body }. */
export function request(world, url) {
  let u; try { u = new URL(/^[a-z]+:\/\//i.test(url) ? url : 'http://' + url); } catch { return { error: 3, text: 'URL rejected: Malformed input to a URL function' }; }
  const port = +(u.port || (u.protocol === 'https:' ? 443 : 80));
  if (LOCAL.includes(u.hostname)) {
    const p = world.onPort(port);
    if (!p) return { error: 7, text: `Failed to connect to ${u.hostname} port ${port} after 0 ms: Couldn't connect to server`, u, port };
    return { ...respond(world, p, u.pathname), u, port };
  }
  const h = world.net.hosts[u.hostname];
  if (!world.net.online || !h) return { error: 6, text: `Could not resolve host: ${u.hostname}`, u, port };
  if (h.up === false) return { error: 28, text: `Failed to connect to ${u.hostname} port ${port} after 10002 ms: Timeout was reached`, u, port };
  return { ...(h.http[u.pathname] ?? { status: 404, type: 'text/html', body: '<h1>404 Not Found</h1>\n' }), u, port };
}
define(ALL, 'curl', async (ctx) => {
  const { flags, rest } = parseArgs(ctx.args, { takes: ['o', 'X', 'H', 'd', 'output', 'request', 'header', 'data', 'w', 'm'] });
  if (!rest[0]) { ctx.err("curl: try 'curl --help' or 'curl --manual' for more information\n"); return 2; }
  const r = request(ctx.world, rest[0]);
  await ctx.wait(r.error === 28 ? 900 : 150);
  if (r.error) { if (!flags.s || flags.S) ctx.err(`curl: (${r.error}) ${r.text}\n`); return r.error; }
  const head = `HTTP/1.1 ${r.status} ${REASONS[r.status] ?? ''}\nContent-Type: ${r.type}\nContent-Length: ${byteLength(r.body)}\n\n`;
  if (flags.v) ctx.err(`* Connected to ${r.u.hostname} port ${r.port}\n> GET ${r.u.pathname} HTTP/1.1\n> Host: ${r.u.host}\n>\n${head.replace(/^(?=.)/gm, '< ')}`);
  if (flags.f && r.status >= 400) { ctx.err(`curl: (22) The requested URL returned error: ${r.status}\n`); return 22; }
  const text = flags.I || flags.head ? head : (flags.i ? head : '') + r.body, file = flags.o ?? flags.output ?? (flags.O ? rest[0].split('/').pop() : null);
  if (file && !['/dev/null', 'NUL'].includes(file)) { ctx.fs.write(file, text); if (!flags.s) ctx.err(`  % Total    % Received   Time\n100  ${byteLength(text)}  100  ${byteLength(text)}   0:00:01\n`); } else if (!file) ctx.out(text);
});
define(['ps'], ['Invoke-WebRequest', 'iwr', 'wget'], (ctx) => {
  const url = ctx.args.find((a) => !a.startsWith('-')), r = request(ctx.world, url ?? '');
  if (r.error) { ctx.err(`Invoke-WebRequest: ${r.error === 7 ? 'No connection could be made because the target machine actively refused it.' : r.error === 6 ? 'No such host is known.' : 'The request timed out.'}\n`); return 1; }
  ctx.out(`\nStatusCode        : ${r.status}\nStatusDescription : ${REASONS[r.status] ?? ''}\nContent           : ${r.body.split('\n').join('\n                    ').trimEnd()}\n\n`);
}, { kind: 'cmdlet' });

define(ALL, 'ping', async (ctx) => {
  const { flags, rest } = parseArgs(ctx.args.map((a) => (ctx.win && /^\/n$/i.test(a) ? '-n' : a)), { takes: ['c', 'n', 'W', 'w', 'i'] }), host = rest[0];
  if (!host) { ctx.err(ctx.win ? 'Usage: ping [-n count] target_name\n' : 'ping: usage error: Destination address required\n'); return 1; }
  const local = LOCAL.includes(host), h = local ? { ip: '127.0.0.1', ms: 0.04 } : Object.entries(ctx.world.net.hosts).find(([n, v]) => n === host || v.ip === host)?.[1];
  if (!h || (!local && !ctx.world.net.online)) { ctx.err(ctx.win ? `Ping request could not find host ${host}. Please check the name and try again.\n` : `ping: ${host}: Name or service not known\n`); return ctx.win ? 1 : 2; }
  const n = Math.min(+(flags.c ?? flags.n ?? 4), 10), up = h.up !== false;
  ctx.out(ctx.win ? `\nPinging ${host} [${h.ip}] with 32 bytes of data:\n` : `PING ${host} (${h.ip}) 56(84) bytes of data.\n`);
  const ms = [];
  for (let i = 1; i <= n; i++) {
    await ctx.wait(400);
    const t = +(h.ms + ((i * 7) % 5) / 10).toFixed(local ? 3 : 1); ms.push(t);
    if (up) ctx.out(ctx.win ? `Reply from ${h.ip}: bytes=32 time${t < 1 ? '<1' : '=' + Math.round(t)}ms TTL=${local ? 128 : 54}\n` : `64 bytes from ${h.ip}: icmp_seq=${i} ttl=${local ? 64 : 54} time=${t} ms\n`);
    else if (ctx.win) ctx.out('Request timed out.\n');
  }
  const loss = up ? 0 : 100, avg = (ms.reduce((a, b) => a + b, 0) / n).toFixed(1);
  ctx.out(ctx.win ? `\nPing statistics for ${h.ip}:\n    Packets: Sent = ${n}, Received = ${up ? n : 0}, Lost = ${up ? 0 : n} (${loss}% loss)\n` : `\n--- ${host} ping statistics ---\n${n} packets transmitted, ${up ? n : 0} received, ${loss}% packet loss\n${up ? `rtt min/avg/max = ${Math.min(...ms)}/${avg}/${Math.max(...ms)} ms\n` : ''}`);
  return up ? 0 : 1;
});
define(B, 'ifconfig', (ctx) => ctx.out('eth0: flags=4163<UP,BROADCAST,RUNNING,MULTICAST>  mtu 1500\n        inet 192.168.1.42  netmask 255.255.255.0  broadcast 192.168.1.255\n        ether 02:42:c0:a8:01:2a  txqueuelen 1000  (Ethernet)\n\nlo: flags=73<UP,LOOPBACK,RUNNING>  mtu 65536\n        inet 127.0.0.1  netmask 255.0.0.0\n'));
define(B, 'ip', (ctx) => {
  const what = ctx.args.find((a) => !a.startsWith('-')) ?? '';
  if (/^a/.test(what)) ctx.out('1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 state UNKNOWN\n    inet 127.0.0.1/8 scope host lo\n2: eth0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 state UP\n    link/ether 02:42:c0:a8:01:2a brd ff:ff:ff:ff:ff:ff\n    inet 192.168.1.42/24 brd 192.168.1.255 scope global eth0\n');
  else if (/^r/.test(what)) ctx.out('default via 192.168.1.1 dev eth0\n192.168.1.0/24 dev eth0 scope link src 192.168.1.42\n');
  else { ctx.err('Usage: ip [ OPTIONS ] OBJECT { COMMAND | help }\nTry: ip addr   or   ip route\n'); return 255; }
});
define(W, 'ipconfig', (ctx) => ctx.out('\nWindows IP Configuration\n\n\nEthernet adapter Ethernet:\n\n   IPv4 Address. . . . . . . . . . . : 192.168.1.42\n   Subnet Mask . . . . . . . . . . . : 255.255.255.0\n   Default Gateway . . . . . . . . . : 192.168.1.1\n\n'));

const listening = (ctx) => ctx.machine.procs.filter((p) => p.port);
define(B, 'lsof', (ctx) => {
  const port = +/:(\d+)/.exec(ctx.args.join(' '))?.[1], l = listening(ctx).filter((p) => !port || p.port === port);
  if (!l.length) return 1;
  if (ctx.args.some((a) => /^-[a-z]*t/.test(a))) { ctx.out(l.map((p) => p.pid + '\n').join('')); return; }
  ctx.out(table([['COMMAND', 'PID', 'USER', 'FD', 'TYPE', 'NODE', 'NAME'], ...l.map((p) => [p.name, p.pid, p.user, '18u', 'IPv4', 'TCP', `*:${p.port} (LISTEN)`])], [1]));
});
define(B, ['ss', 'netstat'], (ctx) => ctx.out(table([['State', 'Local Address:Port', 'Process'], ...listening(ctx).map((p) => ['LISTEN', '0.0.0.0:' + p.port, `users:(("${p.name}",pid=${p.pid},fd=18))`])])));
define(W, 'netstat', (ctx) => ctx.out('\nActive Connections\n\n  Proto  Local Address          Foreign Address        State           PID\n' + listening(ctx).map((p) => `  TCP    ${('0.0.0.0:' + p.port).padEnd(22)} ${'0.0.0.0:0'.padEnd(22)} LISTENING       ${p.pid}\n`).join('')));
