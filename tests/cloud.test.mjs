// Account synchronisation against a stand-in for Firebase. The real service is not contacted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Cloud } from '../js/firebase/cloud.js';
import { Progress } from '../js/progress/store.js';
globalThis.addEventListener ??= () => {};
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const fake = (db, { fail = false } = {}) => { let cb; const api = { signIn: async () => cb({ uid: 'u1', displayName: 'Sam' }), signOut: async () => cb(null), onUser: (f) => { cb = f; }, get: async (p) => { if (api.fail) throw Object.assign(new Error('x'), { code: 'unavailable' }); return db[p.join('/')] ?? null; }, set: async (p, d) => { if (api.fail) throw Object.assign(new Error('x'), { code: 'unavailable' }); db[p.join('/')] = structuredClone(d); }, fail }; return api; };
const settle = () => new Promise((r) => setTimeout(r, 20));
const device = async (db) => { const p = new Progress(memory()), api = fake(db), c = new Cloud(p, { config: {}, load: async () => api }); await c.start(); return { p, c, api }; };

test('without a configuration nothing is loaded', async () => { const c = new Cloud(new Progress(memory()), { config: null, load: () => assert.fail('must not load') }); await c.start(); assert.equal(c.ready, false); });
test('guest progress joins the account at sign-in', async () => {
  const db = {}, a = await device(db); a.p.complete('lessons', 'pipes', 30); await a.c.signIn(); await settle(); assert.equal(db['users/u1/data/progress'].xp, 30);
  const b = await device(db); b.p.complete('missions', 'first-project', 40); await b.c.signIn(); await settle(); assert.equal(b.p.data.xp, 70); assert.ok(b.p.data.lessons.pipes); assert.equal(db['users/u1/data/progress'].xp, 70);
  a.p.complete('drills', 'dr-count', 20); await a.c.push(); assert.equal(JSON.parse(db['users/u1/data/progress'].json).missions['first-project'].xp, 40, 'the other device is not overwritten');
});
test('an outage keeps local progress', async () => { const d = await device({}); d.p.complete('lessons', 'x', 10); d.api.fail = true; await d.c.signIn(); await settle(); assert.equal(d.p.data.xp, 10); assert.match(d.c.status, /unavailable/); });
test('deleting progress also clears the account', async () => { const db = {}, d = await device(db); d.p.complete('lessons', 'x', 10); await d.c.signIn(); await settle(); d.p.reset(); await d.c.push(true); assert.equal(db['users/u1/data/progress'].xp, 0); });
test('documents match the shape that firestore.rules accepts', async () => { const db = {}, d = await device(db); await d.c.signIn(); await settle(); assert.deepEqual(Object.keys(db['users/u1/data/progress']).sort(), ['json', 'updated', 'xp']); });
