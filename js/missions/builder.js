// Prepares the world a scenario starts in. Setup uses the real engines, so its Git history and node_modules are genuine.
import { World, HOME } from '../core/world.js';
import { createShell } from '../terminal/engine.js';
import { silentIo } from '../terminal/shell.js';
import { createHubRepo, hubCommit, urlFor } from '../git/hub.js';
import { join, resolve } from '../filesystem/paths.js';
import { site, recipes, TEAM } from '../data/projects.js';

const DAY = 864e5;
export const full = (p) => (p.startsWith('~') ? HOME + p.slice(1) : resolve(HOME, p));

export class Builder {
  constructor(world) { this.world = world; this.cwd = HOME; this.sh = createShell(world, { ...silentIo(), headless: true, tty: false, prompt: async () => 'y' }); }
  /** Everything after this happens that many days before now. */
  ago(days) { this.world.data.offset = -days * DAY; return this; }
  files(base, map) { this.world.fs.plant(full(base), map); return this; }
  async run(dir, ...lines) {
    this.sh.cwd = full(dir);
    for (const l of lines) { const r = await this.sh.run(l); if (r.incomplete) throw new Error('Incomplete setup line: ' + l); this.world.data.offset += 6e5; }
    return this;
  }
  hub(key, files, { days = 20, msg = 'Start the project', author = TEAM.ana, ...rest } = {}) { createHubRepo(this.world, key, { files, msg, author, at: Date.now() - days * DAY, ...rest }); return this; }
  teammate(key, files, msg, { branch = 'main', author = TEAM.ana, hours = 3 } = {}) { hubCommit(this.world, key, { branch, files, msg, author, at: Date.now() - hours * 36e5 }); return this; }
  process(p) { this.world.spawn({ cwd: HOME, bg: true, ...p }); return this; }
  /** The garden-club project with two commits and installed packages. */
  async garden() { const d = '~/projects/garden-club'; this.files(d, site); await this.ago(5).run(d, 'git init', 'git add .', 'git commit -m "Add the site"', 'npm install', 'git add .', 'git commit -m "Add lock file"'); return this.start(d); }
  start(dir) { this.cwd = full(dir); return this; }
}

/** The sample computer used by the reference and lesson examples: a small site with history and a remote. */
export async function demoWorld() {
  const w = new World(), b = new Builder(w);
  b.hub('sam-learner/recipe-box', recipes);
  b.hub('sam-learner/garden-club', { 'README.md': '# Garden Club\n' }, { days: 9, author: undefined });
  await b.ago(8).run('~/projects', `git clone ${urlFor('sam-learner/garden-club')}`);
  b.files('~/projects/garden-club', site);
  await b.run('~/projects/garden-club', 'git add .gitignore package.json index.html README.md', 'git commit -m "Add project files"', 'git add src', 'git commit -m "Add greeting and styles"', 'git push');
  b.process({ name: 'node', cmd: 'node node_modules/.bin/vite', port: 5173, server: { kind: 'static', root: join(HOME, 'projects/garden-club') } });
  w.data.offset = 0; w.data.log = [];
  b.start('~/projects/garden-club');
  return { world: w, cwd: b.cwd };
}
/** Free play starts here: a home folder with one project to clone. */
export function freshSandbox() {
  const w = new World(), b = new Builder(w);
  b.hub('sam-learner/recipe-box', recipes, { days: 12 });
  b.hub('garden-club/website', site, { days: 5, collaborators: [] });
  b.files('~', { 'Documents/welcome.txt': 'This computer exists only in your browser tab.\nTry things. You cannot break anything real.\n' });
  w.data.log = [];
  return w;
}
