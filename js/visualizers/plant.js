// One plant per course. It grows with every finished lesson, so progress is something you can see.
import { h } from '../components/dom.js';
const POTS = [['#e07a5f', '#c45f45'], ['#5fa8d3', '#437fa6'], ['#f2b233', '#cf9118'], ['#8d6bb8', '#6e4f97'], ['#e58aa0', '#c26c83'], ['#4fa38a', '#38806b'], ['#d98f4e', '#b67236'], ['#6d83c9', '#5167ab']];
const BLOOMS = ['#ffcf5c', '#ff8fa8', '#ffffff', '#ff9d5c', '#c7a2f5', '#ffd9e2', '#8fd0ff', '#ffe37a'];
const LEAF = 'light-dark(#3f9a66, #5fbf8a)', DARK = 'light-dark(#2d7a4e, #429a6b)';
const leaf = (x, y, r, s = 1, c = LEAF) => h('path', { d: 'M0 0C4 -13 19 -17 27 -9C22 3 9 6 0 0Z', transform: `translate(${x} ${y}) rotate(${r}) scale(${s})`, fill: c });
/** part: 0 to 1 */
export function plant(i, part) {
  const [a, b] = POTS[i % 8], bloom = BLOOMS[i % 8], g = [], stage = part <= 0 ? 0 : part < 0.34 ? 1 : part < 0.67 ? 2 : part < 1 ? 3 : 4, top = [0, 116, 92, 66, 52][stage], bend = i % 2 ? 5 : -5;
  if (stage) {
    g.push(h('path', { d: `M60 134C${60 + bend} ${(134 + top) / 2} ${60 - bend} ${(134 + top) / 2} 60 ${top}`, stroke: DARK, 'stroke-width': 4, fill: 'none', 'stroke-linecap': 'round' }));
    g.push(leaf(60, top + 3, -22, 0.8), leaf(60, top + 3, -160, 0.8, DARK));
    if (stage > 1) g.push(leaf(60, 118, -14, 1), leaf(60, 112, -166, 1, DARK)); if (stage > 2) g.push(leaf(60, 98, -30, 1.12), leaf(60, 92, -152, 1.12, DARK), leaf(60, 80, -8, 0.9));
    if (stage === 4) for (const [x, y, r] of [[60, 42, 1], [33, 64, 0.72], [88, 60, 0.72]]) { g.push(h('path', { d: `M60 80Q${x} ${y + 20} ${x} ${y}`, stroke: DARK, 'stroke-width': 3, fill: 'none' })); g.push(h('g', { transform: `translate(${x} ${y}) scale(${r})` }, [0, 72, 144, 216, 288].map((d) => h('ellipse', { cx: 0, cy: -11, rx: 7.5, ry: 11, transform: `rotate(${d})`, fill: bloom, stroke: '#35263c22' })), h('circle', { r: 6.5, fill: '#e39a1c' }))); }
  }
  return h('svg', { viewBox: '0 0 120 190', 'aria-hidden': 'true' }, h('ellipse', { cx: 63, cy: 185, rx: 38, ry: 4.5, fill: '#35263c26' }), g, h('ellipse', { cx: 60, cy: 135, rx: 32, ry: 6, fill: '#5b4034' }), stage === 0 && h('path', { d: 'M56 134q4 -8 8 0', stroke: LEAF, 'stroke-width': 3, fill: 'none', 'stroke-linecap': 'round' }),
    h('path', { d: 'M29 146H91L83 182Q82 186 78 186H42Q38 186 37 182Z', fill: a }), h('path', { d: 'M74 146H91L83 182Q82 186 78 186H68Z', fill: b }), h('path', { d: 'M24 133Q60 143 96 133V146Q96 149 93 149H27Q24 149 24 146Z', fill: a }), h('path', { d: 'M77 138Q88 136 96 133V146Q96 149 93 149H77Z', fill: b }), h('path', { d: 'M31 141Q44 143.500 56 144', stroke: '#ffffff66', 'stroke-width': 2.5, fill: 'none', 'stroke-linecap': 'round' }));
}
/** The window behind the plants: morning light, or the moon after dark. */
export const windowScene = () => h('svg.window', { viewBox: '0 0 330 236', 'aria-hidden': 'true' },
  h('rect', { x: 10, y: 6, width: 310, height: 230, rx: 14, fill: 'light-dark(#ffffff, #5c496c)' }), h('rect', { x: 24, y: 20, width: 282, height: 216, fill: 'light-dark(#bfe3f7, #20304c)' }),
  h('circle', { cx: 244, cy: 74, r: 27, fill: 'light-dark(#ffd76a, #f3ead2)' }), h('circle', { cx: 233, cy: 67, r: 24, fill: 'light-dark(transparent, #20304c)' }),
  h('path', { d: 'M46 90q-2 -17 17 -16q9 -19 28 -8q22 -4 24 24z', fill: 'light-dark(#ffffff, #33476a)' }), h('path', { d: 'M24 176Q86 128 150 166T306 148V236H24Z', fill: 'light-dark(#a9d9b6, #2a4d49)' }), h('path', { d: 'M24 206Q100 168 186 200T306 190V236H24Z', fill: 'light-dark(#7cc492, #1f3f3c)' }),
  h('path', { d: 'M196 190v-25l17 -14 17 14v25z', fill: 'light-dark(#fff6ec, #6b567d)' }), h('path', { d: 'M190 168l23 -20 23 20z', fill: 'light-dark(#e07a5f, #a35d6b)' }), h('rect', { x: 208, y: 173, width: 10, height: 11, fill: 'light-dark(#5fa8d3, #ffd76a)' }),
  h('rect', { x: 159, y: 20, width: 12, height: 216, fill: 'light-dark(#ffffff, #5c496c)' }), h('rect', { x: 24, y: 114, width: 282, height: 10, fill: 'light-dark(#ffffff, #5c496c)' }));
