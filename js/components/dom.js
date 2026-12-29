// Small helpers for building the page. Text is always set as text, never parsed as HTML.
import { parseAnsi } from '../terminal/ansi.js';
const SVG = 'http://www.w3.org/2000/svg', SVG_TAGS = new Set(['svg', 'path', 'circle', 'g', 'text', 'rect', 'ellipse', 'line', 'title', 'tspan', 'defs', 'clipPath', 'polygon']);

/** h('button.btn.main', { onclick }, 'Save', icon('check')) */
export function h(tag, props, ...kids) {
  const [name, ...classes] = tag.split('.'), svg = SVG_TAGS.has(name), el = svg ? document.createElementNS(SVG, name) : document.createElement(name);
  if (props instanceof Node || typeof props !== 'object' || props === null || Array.isArray(props)) { kids.unshift(props); props = {}; }
  if (classes.length) el.setAttribute('class', classes.join(' '));
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.setAttribute('class', [...classes, v].join(' '));
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (!svg && k in el && !['list', 'form', 'role'].includes(k) && typeof v !== 'string') el[k] = v;
    else if (k === 'value' || k === 'srcdoc') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) { for (const k of kids) { if (k === null || k === undefined || k === false) continue; if (Array.isArray(k)) add(el, k); else el.append(k instanceof Node ? k : String(k)); } }
export const fill = (el, ...kids) => { el.replaceChildren(); add(el, kids); return el; };

/** `code` and **bold** inside plain content strings. */
export function rich(text) {
  return String(text).split(/(`[^`]+`|\*\*[^*]+\*\*)/).filter(Boolean).map((s) => (s[0] === '`' && s.length > 2 ? h('code', s.slice(1, -1)) : s.startsWith('**') ? h('strong', s.slice(2, -2)) : s));
}
export const ansi = (text, cls = '') => parseAnsi(text).map((s) => (s.cls || cls ? h('span', { class: `${s.cls} ${cls}`.trim() }, s.text) : document.createTextNode(s.text)));

const ICONS = {
  home: 'M4 11 12 4l8 7M6 10v10h12V10M10 20v-6h4v6', book: 'M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h10', flag: 'M6 21V4M6 5h11l-2 4 2 4H6', prompt: 'M4 6l6 6-6 6M12 18h8', search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM16 16l5 5',
  wrench: 'M14 7a4 4 0 0 1 5-4l-2.5 2.5 2 2L21 5a4 4 0 0 1-5 5l-8.5 9a2 2 0 0 1-3-3z', quiz: 'M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2M12 17.5v.01M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', branch: 'M7 5v14M7 5a2 2 0 1 0 0-.01M7 19a2 2 0 1 0 0-.01M17 7a2 2 0 1 0 0-.01M17 9c0 5-10 3-10 7',
  medal: 'M12 14a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM9 13l-2 8 5-3 5 3-2-8', user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6', check: 'M5 13l4.5 4.5L19 7', x: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', lock: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v9H5z', star: 'M12 4l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z',
  flame: 'M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 1-3-1-5 1-9z', bulb: 'M9 18h6M10 21h4M8 14a6 6 0 1 1 8 0c-1 1-1 2-1 2H9s0-1-1-2z', menu: 'M4 7h16M4 12h16M4 17h16', arrow: 'M5 12h14M13 6l6 6-6 6', back: 'M19 12H5M11 6l-6 6 6 6', stop: 'M7 7h10v10H7z', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', broom: 'M14 4l6 6M12 6l6 6-8 8H4v-6z',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4', folder: 'M3 6h6l2 2h10v11H3z', box: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9', boxes: 'M3 13h8v8H3zM13 13h8v8h-8zM8 3h8v8H8z', cloud: 'M7 18a4 4 0 0 1 0-8 6 6 0 0 1 11-1 4.5 4.5 0 0 1 0 9z', commit: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM2 12h6M16 12h6', merge: 'M6 5v14M6 5a1.5 1.5 0 1 0 0-.01M6 19a1.5 1.5 0 1 0 0-.01M18 15a1.5 1.5 0 1 0 0-.01M6 6c0 6 6 8 10.500 8.500',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z', globe: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18', compass: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM15.500 8.500l-2 5-5 2 2-5z', path: 'M5 19a2 2 0 1 0 0-.01M19 5a2 2 0 1 0 0-.01M7 19h7a4 4 0 0 0 0-8h-4a3 3 0 0 1 0-6h7', layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5', play: 'M8 5l11 7-11 7z', up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6', reset: 'M4 12a8 8 0 1 0 3-6M4 4v5h5', cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
};
export const icon = (name, label) => h('svg', { class: 'icon', viewBox: '0 0 24 24', ...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' }) }, h('path', { d: ICONS[name] ?? ICONS.file }));

let toasts;
export function toast(text, name = 'star') {
  if (!toasts) { toasts = h('div.toasts', { role: 'status', 'aria-live': 'polite' }); document.body.append(toasts); }
  const t = h('div.toast', icon(name), h('span', text)); toasts.append(t); setTimeout(() => t.remove(), 5200);
}
/** Opens a dialog. `build(close)` returns its content. Resolves with whatever is passed to close. */
export function dialog(build, { cls = '', label } = {}) {
  return new Promise((done) => {
    let value = null; const back = document.activeElement, d = h('dialog', { class: cls, 'aria-label': label });
    const close = (v = null) => { value = v; d.close(); };
    d.append(build(close)); d.addEventListener('close', () => { d.remove(); back?.focus?.({ preventScroll: true }); done(value); }); document.body.append(d); d.showModal();
  });
}
export const confirmBox = (title, text, yes = 'Continue') => dialog((close) => h('div.dialog', h('h2', title), h('p', text), h('div.row', h('button.btn.main', { onclick: () => close(true) }, yes), h('button.btn', { onclick: () => close(false), autofocus: true }, 'Cancel'))), { label: title });
/** Mini terminal picture of commands and their real output. */
export const shot = (rows) => h('pre.shot', { tabindex: '0' }, rows.map((r, i) => [i ? '\n' : '', r.prompt !== undefined ? [h('span.p', r.prompt), h('b', r.cmd)] : ansi(r.text.replace(/\n$/, ''), r.err ? 'a-red' : '')]));
