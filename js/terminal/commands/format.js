// Shared formatting for listings and dates.
import { MONTHS, DAYS, two, byteLength } from '../../core/util.js';

export const modeString = (n) => {
  const bits = [6, 3, 0].map((s) => { const v = (n.mode >> s) & 7; return (v & 4 ? 'r' : '-') + (v & 2 ? 'w' : '-') + (v & 1 ? 'x' : '-'); }).join('');
  return (n.t === 'd' ? 'd' : '-') + bits;
};
export const size = (n) => (n.t === 'd' ? 4096 : byteLength(n.data));
export const human = (b) => (b < 1024 ? String(b) : b < 1048576 ? (b / 1024).toFixed(b < 10240 ? 1 : 0) + 'K' : (b / 1048576).toFixed(1) + 'M');
export const lsDate = (t) => { const d = new Date(t); return `${MONTHS[d.getMonth()]} ${String(d.getDate()).padStart(2)} ${two(d.getHours())}:${two(d.getMinutes())}`; };
export const unixDate = (t) => { const d = new Date(t), z = zone(d); return `${DAYS[d.getDay()]} ${MONTHS[d.getMonth()]} ${String(d.getDate()).padStart(2)} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())} ${z} ${d.getFullYear()}`; };
export const zone = (d) => { const o = -d.getTimezoneOffset(); return (o < 0 ? '-' : '+') + two(Math.floor(Math.abs(o) / 60)) + two(Math.abs(o) % 60); };
export const winDate = (t, wide) => { const d = new Date(t), h = d.getHours() % 12 || 12; return `${two(d.getMonth() + 1)}/${two(d.getDate())}/${d.getFullYear()}  ${wide ? two(h) : String(h).padStart(2)}:${two(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`; };

export const psDate = (t) => { const [d, ...rest] = winDate(t).split('  '); return `${d} ${rest.join('').trim().padStart(8)}`; };

/** Column layout used by ls. */
export function columns(items, width) {
  if (!items.length) return '';
  const w = Math.max(...items.map((i) => i.len)) + 2, cols = Math.max(1, Math.floor(width / w)), rows = Math.ceil(items.length / cols);
  let s = '';
  if (items.reduce((n, i) => n + i.len + 2, 0) <= width) return items.map((i) => i.text).join('  ') + '\n';
  for (let r = 0; r < rows; r++) s += items.filter((_, i) => i % rows === r).map((i) => i.text + ' '.repeat(w - i.len)).join('').trimEnd() + '\n';
  return s;
}
/** Text table with aligned columns; `right` lists right-aligned column numbers. */
export function table(rows, right = [], gap = 2) {
  const w = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length)));
  return rows.map((r) => r.map((v, i) => (right.includes(i) ? String(v).padStart(w[i]) : String(v).padEnd(w[i]))).join(' '.repeat(gap)).trimEnd()).join('\n') + '\n';
}
export const paint = (c, name, node) => (node?.t === 'd' ? c.blue(name) : node && node.mode & 0o111 ? c.green(name) : /\.(zip|tgz|gz|tar)$/.test(name) ? c.red(name) : name);
