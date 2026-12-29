// The simulated GitHub. Repositories here are ordinary bare repositories, so push and fetch move real objects.
import { Repo, newState } from './repo.js';
import { mergeTrees } from './merge.js';

export const HOST = 'https://github.com/';
export const urlFor = (key) => `${HOST}${key}.git`;
/** https://github.com/ana/site.git and git@github.com:ana/site.git → ana/site */
export function keyFromUrl(url) {
  const m = /^(?:https?:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url);
  return m ? m[1] : null;
}
export const isSsh = (url) => /^(git@|ssh:)/.test(url);
export const hubRepo = (world, key) => (world.hub.repos[key] ? new Repo(world, world.hub.repos[key].repo) : null);

export function createHubRepo(world, key, { about = '', files = null, author = null, msg = 'Initial commit', at, visibility = 'public', collaborators = [] } = {}) {
  const [owner, name] = key.split('/');
  world.hub.repos[key] = { owner, name, about, visibility, repo: newState('main', true), pulls: [], collaborators };
  if (files) hubCommit(world, key, { files, msg, author, at });
  world.emit('hub', { op: 'create', key });
  return hubRepo(world, key);
}
/** A commit that appears on the server without the learner: a teammate's push. files: { path: text | null } */
export function hubCommit(world, key, { branch = 'main', from = 'main', files, msg, author, at = world.now() }) {
  const r = hubRepo(world, key), ref = 'refs/heads/' + branch, parent = r.s.refs[ref] ?? r.s.refs['refs/heads/' + from] ?? null;
  const tree = { ...(r.commit(parent)?.tree ?? {}) };
  for (const [p, text] of Object.entries(files)) { if (text === null) delete tree[p]; else tree[p] = { h: r.putBlob(text), m: '100644' }; }
  const who = author ?? { name: 'Sam Learner', email: 'sam@example.com' };
  r.s.refs[ref] = r.putCommit({ tree, parents: parent ? [parent] : [], msg, ...who, at });
  world.emit('hub', { op: 'commit', key });
  return r.s.refs[ref];
}
export function openPull(world, key, { from, to = 'main', title }) {
  const h = world.hub.repos[key], n = h.pulls.length + 1;
  h.pulls.push({ n, from, to, title, state: 'open' });
  world.emit('hub', { op: 'pull', key });
  return n;
}
/** Merges a pull request on the server. Returns the conflicting files, or none. */
export function mergePull(world, key, n) {
  const pr = world.hub.repos[key].pulls.find((p) => p.n === n), r = hubRepo(world, key);
  const a = r.s.refs['refs/heads/' + pr.to], b = r.s.refs['refs/heads/' + pr.from], base = r.mergeBase(a, b);
  const res = mergeTrees((h) => r.blob(h), (t) => r.putBlob(t), r.commit(base)?.tree ?? {}, r.commit(a).tree, r.commit(b).tree, { ours: pr.to, theirs: pr.from });
  const bad = Object.keys(res.conflicts);
  if (bad.length) return bad;
  r.s.refs['refs/heads/' + pr.to] = r.putCommit({ tree: res.files, parents: [a, b], msg: `Merge pull request #${n} from ${key.split('/')[0]}/${pr.from}\n\n${pr.title}`, name: 'Sam Learner', email: 'sam@example.com' });
  pr.state = 'merged';
  world.emit('hub', { op: 'merge', key });
  return [];
}
/** Copies every object the other side lacks and returns how many there were. */
export function copyObjects(from, to, tips) {
  let n = 0; const add = (h) => { if (h && from.s.objects[h] && !to.s.objects[h]) { to.s.objects[h] = from.s.objects[h]; n++; } };
  for (const tip of tips) for (const h of from.ancestors(tip)) { if (to.s.objects[h]) continue; add(h); n++; for (const f of Object.values(from.commit(h).tree)) add(f.h); }
  return n;
}
