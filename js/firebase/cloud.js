// Google sign-in and synchronisation. Without a configuration the app runs in guest mode and loads nothing from Google.
import { Emitter } from '../core/events.js';
import { firebaseConfig, SDK } from './config.js';
import { merge, empty } from '../progress/store.js';

export class Cloud {
  constructor(progress, { config = firebaseConfig, load } = {}) { this.progress = progress; this.config = config; this.load = load ?? loadSdk; this.events = new Emitter(); this.user = null; this.status = ''; this.ready = !!config; }
  #say(s) { this.status = s; this.events.emit('change'); }
  async start() {
    if (!this.config) return;
    try { this.api = await this.load(this.config); } catch (e) { console.warn('Firebase could not be loaded', e); this.ready = false; this.#say('Sign-in is not available right now.'); return; }
    this.api.onUser(async (u) => { this.user = u; this.events.emit('change'); if (u) await this.pull(); });
    this.progress.events.on('change', () => { if (this.user && !this.quiet) { clearTimeout(this.timer); this.timer = setTimeout(() => this.push(), 2500); } });
    addEventListener?.('online', () => this.user && this.push());
  }
  async signIn() { try { await this.api.signIn(); } catch (e) { this.#say(e.code === 'auth/popup-closed-by-user' ? 'Sign-in was cancelled.' : `Sign-in failed (${e.code ?? e.message}).`); } }
  async signOut() { clearTimeout(this.timer); await this.push(); await this.api.signOut(); }
  /** Reads the account's progress and joins it with what was earned here. */
  async pull() {
    this.#say('Loading your progress…');
    try { const remote = await this.api.get(['users', this.user.uid, 'data', 'progress']); this.quiet = true; this.progress.replace(merge(this.progress.data, remote ? JSON.parse(remote.json) : empty())); this.quiet = false; if (!this.progress.data.name && this.user.displayName) { this.progress.data.name = this.user.displayName; } await this.push(); } catch (e) { this.quiet = false; this.#say(`Could not load your progress (${e.code ?? e.message}). It is safe in this browser.`); }
  }
  /** Joins once more before writing, so that a second device is not overwritten. `force` replaces (used after deleting). */
  async push(force = false) {
    if (!this.user || !this.api) return;
    try {
      const path = ['users', this.user.uid, 'data', 'progress'], remote = force ? null : await this.api.get(path);
      if (remote && remote.updated !== this.synced) {   // another device has written since we last looked
        this.quiet = true; this.progress.replace(merge(this.progress.data, JSON.parse(remote.json))); this.quiet = false;
      }
      const d = this.progress.data; await this.api.set(path, { json: JSON.stringify(d), xp: d.xp, updated: d.updated }); this.synced = d.updated; this.#say(`Saved to your account at ${new Date().toLocaleTimeString()}.`);
    } catch (e) { this.#say(`Not saved to your account yet (${e.code ?? e.message}). It will be tried again.`); }
  }
  async saveSandbox(v) {
    if (!this.user) return; clearTimeout(this.box);
    this.box = setTimeout(async () => { const json = JSON.stringify(v); if (json.length > 900000) { this.#say('The sandbox is too large for your account, so it is saved in this browser only.'); return; } try { await this.api.set(['users', this.user.uid, 'sandboxes', 'main'], { json, updated: v.t }); } catch (e) { console.warn(e); } }, 6000);
  }
  async loadSandbox() { try { const r = await this.api.get(['users', this.user.uid, 'sandboxes', 'main']); return r ? JSON.parse(r.json) : null; } catch { return null; } }
}
async function loadSdk(config) {
  const [{ initializeApp }, auth, db] = await Promise.all(['app', 'auth', 'firestore'].map((m) => import(`${SDK}/firebase-${m}.js`)));
  const app = initializeApp(config), a = auth.getAuth(app), store = db.getFirestore(app), provider = new auth.GoogleAuthProvider();
  return { onUser: (fn) => auth.onAuthStateChanged(a, fn), signIn: () => auth.signInWithPopup(a, provider), signOut: () => auth.signOut(a), get: async (path) => { const s = await db.getDoc(db.doc(store, ...path)); return s.exists() ? s.data() : null; }, set: (path, data) => db.setDoc(db.doc(store, ...path), data) };
}
