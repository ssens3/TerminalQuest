import { h, fill, icon, toast, confirmBox } from '../components/dom.js';
import { workspace } from '../components/workspace.js';
import { World } from '../core/world.js';
import { freshSandbox } from '../missions/builder.js';
const KEY = 'tq.sandbox.v1';
/** The sandbox is saved in this browser after every command, and in the account when signed in. */
export const sandboxStore = {
  load() { try { const s = localStorage.getItem(KEY); return s ? JSON.parse(s) : null; } catch { return null; } },
  save(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); return true; } catch { return false; } },
  clear() { try { localStorage.removeItem(KEY); } catch { /* nothing to clear */ } },
};
export function freePlayView({ progress, cloud }) {
  const host = h('div'), note = h('p.small.muted', { role: 'status' }); let ws, timer, off = [], world;
  const open = (saved) => {
    ws?.destroy(); off.forEach((f) => f()); let cwd; try { world = saved ? new World(saved.world) : freshSandbox(); cwd = saved?.cwd; } catch { world = freshSandbox(); }
    if (cwd && !world.fs.isDir(cwd)) cwd = undefined;
    ws = workspace({ world, cwd, progress, suggestions: progress.pref('tips') !== false, panel: 'files' }); fill(host, ws.el); ws.term.focus();
    const save = () => { clearTimeout(timer); timer = setTimeout(() => { const v = { t: Date.now(), cwd: ws.term.now.shell.cwd, world: world.snapshot() }; note.textContent = sandboxStore.save(v) ? 'Saved in this browser. You can close the tab and come back.' : 'This browser does not allow saving, so the sandbox ends with this tab.'; cloud?.saveSandbox(v); }, 700); };
    off = ['command', 'edited', 'hub'].map((t) => world.events.on(t, save));
  };
  const saved = sandboxStore.load(); open(saved); note.textContent = saved ? `Continued from ${new Date(saved.t).toLocaleString()}.` : 'A fresh computer. Everything you do is saved in this browser.';
  if (!saved && cloud?.user) cloud.loadSandbox().then((v) => { if (v && host.isConnected && !world.log.length) { open(v); note.textContent = 'Loaded the sandbox from your account.'; } });
  const reset = async () => { if (await confirmBox('Start with a fresh computer?', 'All files and repositories in this sandbox are deleted. Your XP, lessons and achievements stay.', 'Start fresh')) { sandboxStore.clear(); open(null); toast('A fresh computer is ready', 'reset'); note.textContent = 'A fresh computer.'; } };
  const tips = h('button.btn.tiny', { 'aria-pressed': String(progress.pref('tips') !== false), onclick: () => { const on = progress.pref('tips') === false; progress.pref('tips', on); ws.term.suggestions = on; tips.setAttribute('aria-pressed', String(on)); fill(tips, icon('bulb'), on ? 'Suggestions on' : 'Suggestions off'); if (!on) ws.term.coachText(); } }, icon('bulb'), progress.pref('tips') === false ? 'Suggestions off' : 'Suggestions on');
  return { wide: true, el: h('div.stack', h('header.head', h('div.row.between', h('h1', 'Free play'), h('div.row', tips, h('button.btn.tiny', { onclick: reset }, icon('reset'), 'Fresh environment'))), note), host), destroy: () => { ws.destroy(); off.forEach((f) => f()); } };
}
