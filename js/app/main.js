// Start-up: progress, theme, navigation, routes, then (optionally) the account.
import { h } from '../components/dom.js';
import { Progress } from '../progress/store.js';
import { Cloud } from '../firebase/cloud.js';
import { navigation } from '../navigation/nav.js';
import { router } from './router.js';

const storage = (() => { try { localStorage.setItem('tq.test', '1'); localStorage.removeItem('tq.test'); return localStorage; } catch { return null; } })();
const progress = new Progress(storage), cloud = new Cloud(progress), root = document.documentElement, given = root.dataset.theme;
const applyPrefs = () => { const t = progress.pref('theme'); if (t === 'system') { if (given) root.dataset.theme = given; else delete root.dataset.theme; } else root.dataset.theme = t; };
applyPrefs();
const app = document.getElementById('app'), main = h('main', { id: 'main', tabindex: '-1' }), nav = navigation({ progress, cloud });
app.replaceChildren(nav.side, h('div', nav.top, main)); app.after(nav.veil);
document.querySelector('.skip')?.addEventListener('click', (e) => { e.preventDefault(); main.focus(); });
router(main, { progress, cloud, applyPrefs }, (route) => { nav.draw(route); nav.close(); });
addEventListener('storage', (e) => { if (e.key === 'tq.progress.v1' && e.newValue) { try { progress.data = JSON.parse(e.newValue); nav.draw(); } catch { /* another tab wrote something unreadable */ } } });
cloud.start();
