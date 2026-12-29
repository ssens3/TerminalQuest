// The learner's progress: one plain object, kept in the browser and, after sign-in, in Firestore.
import { Emitter } from '../core/events.js';

const KEY = 'tq.progress.v1';
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const empty = () => ({
  v: 1, xp: 0, updated: 0, name: '',
  lessons: {}, missions: {}, cases: {}, challenges: {}, drills: {}, exercises: {},   // id → { t, xp, … }
  achievements: {}, bookmarks: {}, understood: {}, recent: [],
  days: {}, commands: {}, skills: {}, counters: {}, daily: {}, last: null,
  prefs: { theme: 'system', profile: 'bash', safety: true, coach: true, size: 15, pace: true, at: 0 },
});
/** Joins two histories of the same learner. Nothing that was earned is lost. */
export function merge(a, b) {
  const [x, y] = [{ ...empty(), ...a }, { ...empty(), ...b }], out = { ...empty(), ...((y.updated ?? 0) >= (x.updated ?? 0) ? y : x) };
  for (const k of ['lessons', 'missions', 'cases', 'challenges', 'drills', 'exercises']) { out[k] = { ...x[k] }; for (const [id, v] of Object.entries(y[k])) out[k][id] = !out[k][id] || (v.xp ?? 0) > (out[k][id].xp ?? 0) ? v : out[k][id]; }
  for (const k of ['achievements', 'understood', 'daily']) out[k] = { ...y[k], ...x[k] };
  for (const k of ['days', 'commands', 'counters']) { out[k] = { ...x[k] }; for (const [id, n] of Object.entries(y[k])) out[k][id] = Math.max(out[k][id] ?? 0, n); }
  out.skills = { ...x.skills }; for (const [id, s] of Object.entries(y.skills)) { const o = out.skills[id]; out.skills[id] = o ? { good: Math.max(o.good, s.good), bad: Math.max(o.bad, s.bad), t: Math.max(o.t, s.t) } : s; }
  out.bookmarks = { ...x.bookmarks }; for (const [id, t] of Object.entries(y.bookmarks)) if (Math.abs(t) > Math.abs(out.bookmarks[id] ?? 0)) out.bookmarks[id] = t;   // negative time = removed
  out.prefs = (y.prefs.at ?? 0) >= (x.prefs.at ?? 0) ? { ...x.prefs, ...y.prefs } : { ...y.prefs, ...x.prefs };
  out.xp = Math.max(x.xp, y.xp, earned(out)); out.updated = Math.max(x.updated, y.updated);
  return out;
}
const earned = (p) => ['lessons', 'missions', 'cases', 'challenges', 'drills', 'exercises', 'daily'].reduce((n, k) => n + Object.values(p[k]).reduce((m, v) => m + (v.xp ?? 0), 0), 0);

export class Progress {
  constructor(storage) { this.storage = storage; this.events = new Emitter(); this.data = this.#read(); }
  #read() { try { const s = this.storage?.getItem(KEY); return s ? merge(empty(), JSON.parse(s)) : empty(); } catch { return empty(); } }
  save(what = 'change') {
    this.data.updated = Date.now();
    try { this.storage?.setItem(KEY, JSON.stringify(this.data)); } catch { /* storage full or blocked: progress lives until the tab closes */ }
    this.events.emit('change', what);
  }
  replace(data) { this.data = merge(empty(), data); this.save('replace'); }
  reset() { const { prefs } = this.data; this.data = { ...empty(), prefs }; this.save('reset'); }
  pref(k, v) { if (v === undefined) return this.data.prefs[k]; this.data.prefs[k] = v; this.data.prefs.at = Date.now(); this.save('prefs'); }

  /** Records a finished lesson, mission and so on. XP counts once; a better result later adds the difference. */
  complete(kind, id, xp, extra = {}) {
    const box = this.data[kind], old = box[id], gain = Math.max(0, xp - (old?.xp ?? 0));
    box[id] = { ...old, ...extra, t: old?.t ?? Date.now(), xp: Math.max(xp, old?.xp ?? 0), n: (old?.n ?? 0) + 1 };
    this.data.xp += gain; this.touchDay(); this.save(kind);
    return { gain, first: !old };
  }
  touchDay() { const d = today(); this.data.days[d] = (this.data.days[d] ?? 0) + 1; }
  skill(ids, good) { for (const id of [ids].flat().filter(Boolean)) { const s = this.data.skills[id] ??= { good: 0, bad: 0, t: 0 }; good ? s.good++ : s.bad++; s.t = Date.now(); } }
  count(key, n = 1) { this.data.counters[key] = (this.data.counters[key] ?? 0) + n; }
  command(name) { this.data.commands[name] = (this.data.commands[name] ?? 0) + 1; }
  viewed(cmd) { this.data.recent = [cmd, ...this.data.recent.filter((x) => x !== cmd)].slice(0, 8); this.save('recent'); }
  toggle(kind, id) { const b = this.data[kind]; if (kind === 'bookmarks') b[id] = b[id] > 0 ? -Date.now() : Date.now(); else if (b[id]) delete b[id]; else b[id] = Date.now(); this.save(kind); return this.has(kind, id); }
  has(kind, id) { return kind === 'bookmarks' ? this.data.bookmarks[id] > 0 : !!this.data[kind][id]; }

  /** Days in a row with at least one finished activity. Today may still be open. */
  streak(now = new Date()) {
    const d = new Date(now); let n = 0; if (!this.data.days[today(d)]) d.setDate(d.getDate() - 1);
    while (this.data.days[today(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  /** Level n starts at 50·n·(n−1) XP: 0, 100, 300, 600, 1000 … */
  static level(xp) { let n = 1; while (50 * n * (n + 1) <= xp) n++; const from = 50 * n * (n - 1), to = 50 * n * (n + 1); return { n, from, to, part: (xp - from) / (to - from) }; }
  get level() { return Progress.level(this.data.xp); }
}
